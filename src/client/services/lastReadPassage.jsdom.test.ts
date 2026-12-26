import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "../api/api";
import { onLeavingApp } from "../platform/platformLeavingApp";
import { createLastReadPassage, SAVE_AFTER_MS } from "./lastReadPassage";

const SAVED: ApiResult<null> = { ok: true, value: null };
const FAILED: ApiResult<null> = { ok: false, failure: { type: "network" } };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function reader() {
  const save = vi
    .fn<(storyId: string, passageId: string) => Promise<ApiResult<null>>>()
    .mockResolvedValue(SAVED);
  const leaving = new Array<() => void>();
  const sessionEnding = new Array<() => void>();
  const dataDeleted = new Array<() => void>();
  const { reach } = createLastReadPassage({
    save,
    onLeavingApp: (listener) => leaving.push(listener),
    onSessionEnd: (listener) => sessionEnding.push(listener),
    onDataDeleted: (listener) => dataDeleted.push(listener),
  });

  return {
    reach,
    save,
    waits: async (): Promise<void> => {
      await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    },
    leaves: async (): Promise<void> => {
      for (const listener of leaving) {
        listener();
      }
      await vi.advanceTimersByTimeAsync(0);
    },
    signsOut: (): void => {
      for (const listener of sessionEnding) {
        listener();
      }
    },
    deletesData: (): void => {
      for (const listener of dataDeleted) {
        listener();
      }
    },
  };
}

describe("createLastReadPassage", () => {
  it("saves only the furthest passage of a scroll, once", async () => {
    const { reach, save, waits } = reader();
    reach("aaaaa", "p1");
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS - 1);
    reach("aaaaa", "p2");
    expect(save).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await waits();

    expect(save.mock.calls).toEqual([["aaaaa", "p2"]]);
  });

  // A reader who never pauses must not lose their place: the wait is not put off by each passage.
  it("saves again while the reader goes on", async () => {
    const { reach, save, waits } = reader();
    reach("aaaaa", "p1");
    await waits();
    reach("aaaaa", "p2");
    reach("bbbbb", "p9");
    await waits();

    expect(save.mock.calls).toEqual([
      ["aaaaa", "p1"],
      ["aaaaa", "p2"],
      ["bbbbb", "p9"],
    ]);
  });

  it("saves at once when the reader leaves the app, and not again after", async () => {
    const { reach, save, waits, leaves } = reader();
    reach("aaaaa", "p1");

    await leaves();
    expect(save.mock.calls).toEqual([["aaaaa", "p1"]]);
    await leaves();
    await waits();

    expect(save).toHaveBeenCalledOnce();
  });

  it("stays quiet after a failure, then saves the next passage reached", async () => {
    const { reach, save, waits, leaves } = reader();
    save.mockResolvedValueOnce(FAILED);
    reach("aaaaa", "p1");
    await waits();
    await waits();
    expect(save).toHaveBeenCalledOnce();

    reach("aaaaa", "p2");
    await waits();
    await leaves();

    expect(save.mock.calls.slice(1)).toEqual([["aaaaa", "p2"]]);
  });

  it("tries a failed save again when the reader leaves the app", async () => {
    const { reach, save, waits, leaves } = reader();
    save.mockResolvedValueOnce(FAILED);
    reach("aaaaa", "p1");
    await waits();
    await leaves();

    expect(save.mock.calls).toEqual([
      ["aaaaa", "p1"],
      ["aaaaa", "p1"],
    ]);
  });

  it("keeps a passage reached while an earlier one was being saved", async () => {
    const { reach, save, waits } = reader();
    save.mockImplementationOnce(() => {
      reach("aaaaa", "p2");

      return Promise.resolve(SAVED);
    });
    reach("aaaaa", "p1");
    await waits();
    await waits();

    expect(save.mock.calls).toEqual([
      ["aaaaa", "p1"],
      ["aaaaa", "p2"],
    ]);
  });

  // Pins that a story opened again before its place was saved cannot move that place back.
  it.each([
    { title: "an earlier passage", reached: "p1", story: ["p1", "p2", "p3"], saved: "p3" },
    { title: "a story that lacks the later one", reached: "p2", story: ["p1", "p2"], saved: "p3" },
    { title: "a later passage", reached: "p4", story: ["p3", "p4"], saved: "p4" },
    { title: "the reader's own new passage", reached: "p4", story: undefined, saved: "p4" },
  ])("saves $saved when $title is reached after p3", async ({ reached, story, saved }) => {
    const { reach, save, waits } = reader();
    reach("aaaaa", "p3", ["p1", "p2", "p3"]);
    reach("aaaaa", reached, story);
    await waits();

    expect(save.mock.calls).toEqual([["aaaaa", saved]]);
  });

  it("never saves one person's place for the next person on the device", async () => {
    const { reach, save, waits, leaves, signsOut } = reader();
    reach("aaaaa", "p1");
    signsOut();
    await waits();
    await leaves();
    expect(save).not.toHaveBeenCalled();

    reach("aaaaa", "p1");
    await waits();
    expect(save).toHaveBeenCalledOnce();
  });

  it("drops what it has not saved once the user's data is deleted", async () => {
    const { reach, save, waits, deletesData } = reader();
    reach("aaaaa", "p1");
    deletesData();
    await waits();

    expect(save).not.toHaveBeenCalled();
  });
});

describe("onLeavingApp in a browser", () => {
  it("hears a page that is hidden or closed, and not one that is shown again", () => {
    const listener = vi.fn<() => void>();
    onLeavingApp(listener);
    const shown = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");

    document.dispatchEvent(new Event("visibilitychange"));
    expect(listener).not.toHaveBeenCalled();

    shown.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(listener).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event("pagehide"));
    expect(listener).toHaveBeenCalledTimes(2);
    shown.mockRestore();
  });
});
