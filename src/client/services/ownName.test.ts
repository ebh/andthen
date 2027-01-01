import { afterEach, describe, expect, it, vi } from "vitest";

import { jsonResponse } from "../testing/testFixtures";
import { dropKeptValues } from "./keptValue";
import { createOwnName, keeperForDefaultName, keptName } from "./ownName";
import { setSessionSource, type SessionSource } from "./sessionToken";

const added = vi.hoisted((): { listener: (() => void) | null } => ({ listener: null }));

vi.mock("./account", () => ({
  onDeviceUserAdded: (listener: () => void) => {
    added.listener = listener;

    return () => {
      added.listener = null;
    };
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

function openForm() {
  const name = createOwnName(() => () => undefined);

  return { name, close: name.subscribe(() => undefined) };
}

describe("createOwnName", () => {
  it("knows the name at once when a form opens again, but not a failure to load it", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(500, { error: "internal_error" }))
        .mockResolvedValueOnce(jsonResponse(200, { displayName: "Ana" }))
        .mockResolvedValue(jsonResponse(500, { error: "internal_error" })),
    );
    const first = openForm();
    await vi.waitFor(() => {
      expect(first.name.getSnapshot().type).toBe("failed");
    });
    first.close();

    const second = openForm();
    expect(second.name.getSnapshot()).toEqual({ type: "loading" });
    await vi.waitFor(() => {
      expect(second.name.getSnapshot()).toEqual({ type: "loaded", displayName: "Ana" });
    });
    second.close();

    const third = openForm();
    expect(third.name.getSnapshot()).toEqual({ type: "loaded", displayName: "Ana" });
    third.close();
  });

  // Pins that Settings, still open under the page that changes the name, shows the new one.
  it("shows a default name just set, over an answer that was read before it", async () => {
    const before = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockReturnValue(before.promise));
    const open = openForm();

    keeperForDefaultName()("Zoe");
    before.resolve(jsonResponse(200, { displayName: "Ana" }));
    await before.promise;
    await Promise.resolve();

    expect(open.name.getSnapshot()).toEqual({ type: "loaded", displayName: "Zoe" });
    expect(keptName.get()).toEqual({ type: "loaded", displayName: "Zoe" });
    open.close();
  });

  // Pins that a request which succeeds after a sign-out does not bring the old user's name back.
  it("ignores a default name set by a request sent before what was kept was dropped", () => {
    vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
    const keep = keeperForDefaultName();
    const open = openForm();

    dropKeptValues();
    keep("Zoe");

    expect(keptName.get()).toBeNull();
    expect(open.name.getSnapshot()).toEqual({ type: "loading" });
    open.close();
  });

  // Pins that a home page left open under a story, as in the store apps, stops asking for a name given there.
  it("takes up the kept name when the reader returns, before the reply", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, { displayName: null }))
        .mockReturnValueOnce(new Promise<Response>(() => undefined)),
    );
    const returned = new Set<() => void>();
    const name = createOwnName((listener) => {
      returned.add(listener);

      return () => undefined;
    });
    const close = name.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(name.getSnapshot()).toEqual({ type: "loaded", displayName: null });
    });

    keptName.keep({ type: "loaded", displayName: "Ana" });
    returned.forEach((listener) => {
      listener();
    });

    expect(name.getSnapshot()).toEqual({ type: "loaded", displayName: "Ana" });
    close();
  });

  it("keeps a name it has when it can't be fetched again, and says so when it has none", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(() => Promise.resolve(jsonResponse(500, { error: "internal_error" }))),
    );
    keptName.keep({ type: "loaded", displayName: "Ana" });
    const { name, close } = openForm();
    const heard = vi.fn<() => void>();
    const stopHearing = name.subscribe(heard);
    await vi.waitFor(() => {
      expect(fetch).toHaveBeenCalledOnce();
    });

    // A reload shows that it is loading, so its failure is the only one this form may show.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(name.getSnapshot()).toEqual({ type: "loaded", displayName: "Ana" });
    expect(heard).not.toHaveBeenCalled();

    name.reload();
    await vi.waitFor(() => {
      expect(name.getSnapshot().type).toBe("failed");
    });
    stopHearing();
    close();
  });

  // Pins that the name goes with the account: the server can refuse a session this browser still holds.
  it("drops a name it has when the server refuses the session", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(() =>
        Promise.resolve(jsonResponse(401, { error: "invalid_session_token" })),
      ),
    );
    keptName.keep({ type: "loaded", displayName: "Ana" });
    const { name, close } = openForm();

    await vi.waitFor(() => {
      expect(name.getSnapshot().type).toBe("failed");
    });

    expect(keptName.get()).toBeNull();
    close();
  });

  // Pins the same for a form left open under a story, as in the store apps, when the story hears it.
  it("shows loading at once when a story hears that the session is refused, and drops an older reply", async () => {
    const late = Promise.withResolvers<Response>();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockReturnValueOnce(late.promise)
      .mockResolvedValueOnce(jsonResponse(401, { error: "invalid_session_token" }))
      .mockReturnValue(new Promise<Response>(() => undefined));
    vi.stubGlobal("fetch", fetchMock);
    keptName.keep({ type: "loaded", displayName: "Ana" });
    const returned = new Set<() => void>();
    const name = createOwnName((listener) => {
      returned.add(listener);

      return () => undefined;
    });
    const close = name.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    dropKeptValues();
    expect(name.getSnapshot()).toEqual({ type: "loading" });
    late.resolve(jsonResponse(200, { displayName: "Ana" }));
    await vi.waitFor(() => {
      expect(name.getSnapshot().type).toBe("failed");
    });
    expect(keptName.get()).toBeNull();

    returned.forEach((listener) => {
      listener();
    });
    expect(name.getSnapshot()).toEqual({ type: "loading" });
    close();
  });

  // Pins that one person's name can't stay in a form for whoever uses the browser next.
  it("drops the name when the session ends, and asks for whoever is left", async () => {
    const signedIn: SessionSource = {
      isLoaded: true,
      isSignedIn: true,
      getToken: () => Promise.resolve("jwt"),
    };
    setSessionSource(signedIn);
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, { displayName: "Ana" }))
      .mockResolvedValueOnce(jsonResponse(200, { displayName: null }));
    vi.stubGlobal("fetch", fetchMock);
    const { name, close } = openForm();
    await vi.waitFor(() => {
      expect(name.getSnapshot()).toEqual({ type: "loaded", displayName: "Ana" });
    });

    setSessionSource({ ...signedIn, isSignedIn: false });
    expect(name.getSnapshot()).toEqual({ type: "loading" });
    await vi.waitFor(() => {
      expect(name.getSnapshot()).toEqual({ type: "loaded", displayName: null });
    });

    close();
    setSessionSource(signedIn);
    setSessionSource(null);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  // Joining an account can give the user the account's name. Without the refetch, a form would
  // keep asking for a name and the server would refuse the one it sends.
  it("refetches without going back to loading when a device user has been added, and stops when the form closes", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, { displayName: null }))
      .mockResolvedValueOnce(jsonResponse(200, { displayName: "Ana" }));
    vi.stubGlobal("fetch", fetchMock);
    const stopReturn = vi.fn<() => void>();
    const name = createOwnName(() => stopReturn);
    const close = name.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(name.getSnapshot()).toEqual({ type: "loaded", displayName: null });
    });

    added.listener?.();
    expect(name.getSnapshot()).toEqual({ type: "loaded", displayName: null });

    await vi.waitFor(() => {
      expect(name.getSnapshot()).toEqual({ type: "loaded", displayName: "Ana" });
    });
    close();
    expect(stopReturn).toHaveBeenCalledOnce();
    expect(added.listener).toBeNull();
  });
});
