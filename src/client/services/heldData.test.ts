import { afterEach, describe, expect, it, vi } from "vitest";

import type { fetchMe } from "../api/api";
import { tellDataDeleted } from "./dataDeleted";
import { createHeldData } from "./heldData";
import { dropKeptValues } from "./keptValue";
import { setSessionSource } from "./sessionToken";
import { tellUserChanged } from "./userChanged";

const api = vi.hoisted(() => ({ fetchMe: vi.fn<typeof fetchMe>() }));
vi.mock("../api/api", async (importOriginal) => ({ ...(await importOriginal()), ...api }));

function answer(holdsData: boolean | undefined) {
  api.fetchMe.mockResolvedValueOnce({ ok: true, value: { displayName: null, holdsData } });
}

function open() {
  const returns = new Set<() => void>();
  const held = createHeldData((listener) => {
    returns.add(listener);

    return () => {
      returns.delete(listener);
    };
  });
  const stop = held.subscribe(() => undefined);

  return {
    held,
    stop,
    comeBack: () => {
      for (const listener of returns) {
        listener();
      }
    },
  };
}

const settled = () => vi.waitFor(() => Promise.resolve());

afterEach(() => {
  dropKeptValues();
  setSessionSource(null);
  api.fetchMe.mockReset();
});

describe("createHeldData", () => {
  it("holds nothing as soon as someone else is there, until the server answers for them", async () => {
    answer(true);
    const { held, stop } = open();
    await vi.waitFor(() => {
      expect(held.getSnapshot()).toBe(true);
    });
    answer(true);

    setSessionSource({ isLoaded: true, isSignedIn: true, getToken: () => Promise.resolve("t") });

    expect(held.getSnapshot()).toBe(false);
    await vi.waitFor(() => {
      expect(held.getSnapshot()).toBe(true);
    });
    stop();
  });

  it("holds nothing until the server says it holds something", async () => {
    answer(true);
    const { held, stop } = open();
    expect(held.getSnapshot()).toBe(false);

    await vi.waitFor(() => {
      expect(held.getSnapshot()).toBe(true);
    });
    stop();
  });

  it("takes an older server, which does not say, to hold nothing", async () => {
    answer(undefined);
    const { held, stop } = open();

    await settled();

    expect(held.getSnapshot()).toBe(false);
    stop();
  });

  it("asks again on return, and keeps its answer when that one does not arrive", async () => {
    answer(true);
    const { held, stop, comeBack } = open();
    await vi.waitFor(() => {
      expect(held.getSnapshot()).toBe(true);
    });
    api.fetchMe.mockResolvedValueOnce({ ok: false, failure: { type: "network" } });

    comeBack();
    await settled();

    expect(api.fetchMe).toHaveBeenCalledTimes(2);
    expect(held.getSnapshot()).toBe(true);
    stop();
    comeBack();
    expect(api.fetchMe).toHaveBeenCalledTimes(2);
  });

  it("asks again when a handover has made this device somebody else", async () => {
    answer(false);
    const { held, stop } = open();
    await vi.waitFor(() => {
      expect(api.fetchMe).toHaveBeenCalledOnce();
    });
    answer(true);

    tellUserChanged();

    await vi.waitFor(() => {
      expect(held.getSnapshot()).toBe(true);
    });
    stop();
  });

  it("holds nothing at once when the data has been deleted", async () => {
    answer(true);
    const { held, stop } = open();
    await vi.waitFor(() => {
      expect(held.getSnapshot()).toBe(true);
    });
    answer(false);

    tellDataDeleted();

    expect(held.getSnapshot()).toBe(false);
    expect(api.fetchMe).toHaveBeenCalledTimes(2);
    stop();
  });
});
