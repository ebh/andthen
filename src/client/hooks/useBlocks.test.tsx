import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ADD_DEVICE_USER_LIMIT_MS, addDeviceUserToAccount } from "../services/account";
import {
  createAccountSession,
  type ClerkClient,
  type ClerkSession,
} from "../services/accountSession";
import { jsonResponse, noContentResponse } from "../testing/testFixtures";
import { setSessionSource } from "../services/sessionToken";
import { BLOCKS_WAIT_LIMIT_MS } from "../services/blockList";
import { tellDataDeleted } from "../services/dataDeleted";
import { tellUserChanged } from "../services/userChanged";
import { BlocksProvider, useBlocks } from "./useBlocks";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ben = "u2";

const SIGNED_OUT = { isLoaded: true, isSignedIn: false, getToken: () => Promise.resolve(null) };
const SIGNED_IN = { isLoaded: true, isSignedIn: true, getToken: () => Promise.resolve("t") };

function wrapper({ children }: { children: ReactNode }) {
  return <BlocksProvider>{children}</BlocksProvider>;
}

function listOf(...blockedUserIds: string[]): Response {
  return jsonResponse(200, {
    blocks: blockedUserIds.map((blockedUserId, index) => ({
      id: `b${(index + 1).toString()}`,
      blockedUserId,
    })),
  });
}

function calls(fetchMock: ReturnType<typeof vi.fn<typeof fetch>>): string[] {
  return fetchMock.mock.calls.map(
    ([url, init]) => `${init?.method ?? "GET"} ${typeof url === "string" ? url : ""}`,
  );
}

function openSignedOut(...replies: (Response | Promise<Response>)[]) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const reply of replies) {
    fetchMock.mockReturnValueOnce(Promise.resolve(reply));
  }
  vi.stubGlobal("fetch", fetchMock);
  setSessionSource(SIGNED_OUT);

  return { fetchMock, ...renderHook(() => useBlocks(), { wrapper }) };
}

const clerkSession: ClerkSession = { status: "active", getToken: () => Promise.resolve("t") };

function openWithClerk(...replies: Response[]) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const reply of replies) {
    fetchMock.mockResolvedValueOnce(reply);
  }
  vi.stubGlobal("fetch", fetchMock);
  setSessionSource(null);
  let tell: Parameters<ClerkClient["addListener"]>[0] | null = null;
  let reported: ClerkSession | null | undefined;
  const accountSession = createAccountSession(
    {
      get session() {
        return reported;
      },
      client: undefined,
      setActive: () => Promise.resolve(),
      addListener: (listener) => {
        tell = listener;

        return () => undefined;
      },
    },
    {
      addDeviceUser: addDeviceUserToAccount,
      onDeviceUserAdded: () => () => undefined,
      refreshTurnAlerts: () => Promise.resolve(),
      onSignOutInTab: () => () => undefined,
    },
  );
  accountSession.subscribe(() => undefined);

  return {
    fetchMock,
    clerkSays: (next: ClerkSession | null | undefined) => {
      act(() => {
        reported = next;
        tell?.({ session: next });
      });
    },
  };
}

describe("useBlocks", () => {
  // Pins that nobody goes on seeing the blocks of who this device was before.
  it.each([
    ["the user's data is deleted", tellDataDeleted],
    ["a handover has made this device somebody else", tellUserChanged],
  ])("drops the list and loads it again once %s", async (_name, tell) => {
    const { result, fetchMock } = openSignedOut(listOf(ben), listOf());
    await waitFor(() => {
      expect(result.current.blockIdFor(ben)).toBe("b1");
    });

    act(() => {
      tell();
    });

    expect(result.current.status).toBe("loading");
    expect(result.current.blockIdFor(ben)).toBeNull();
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    expect(calls(fetchMock)).toHaveLength(2);
  });

  it("throws outside a BlocksProvider", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(() => renderHook(() => useBlocks())).toThrow("BlocksProvider");
  });

  // Pins the wiring of the hook to the API and to the account events. The rules it applies are
  // unit tested in blocks.test.ts; without this the page could not change or reload its blocks.
  it("loads, blocks, unblocks, recovers from failures, and follows the account", async () => {
    const block = Promise.withResolvers<Response>();
    const blockRelist = Promise.withResolvers<Response>();
    const retry = Promise.withResolvers<Response>();
    const afterSignOut = Promise.withResolvers<Response>();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(listOf())
      .mockReturnValueOnce(block.promise)
      .mockReturnValueOnce(blockRelist.promise)
      .mockResolvedValueOnce(noContentResponse())
      .mockResolvedValueOnce(listOf())
      .mockResolvedValueOnce(jsonResponse(404, { error: "not_found" }))
      .mockReturnValueOnce(retry.promise)
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(jsonResponse(201, { blockId: "b1" }))
      .mockResolvedValueOnce(listOf("u2"))
      .mockResolvedValueOnce(noContentResponse())
      .mockResolvedValueOnce(listOf("u2", "u3"))
      .mockReturnValueOnce(afterSignOut.promise);
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useBlocks(), { wrapper });
    expect(result.current.status).toBe("loading");
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });

    // Block: what is out shows until the list has reloaded, and a second change is ignored.
    act(() => {
      void result.current.change("block", ben);
      void result.current.change("block", "u3");
    });
    expect(result.current.working).toBe("Blocking…");
    block.resolve(jsonResponse(201, { blockId: "b1" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
    expect(result.current.working).toBe("Blocking…");
    expect(result.current.blockIdFor("u2")).toBeNull();
    blockRelist.resolve(listOf("u2"));
    await waitFor(() => {
      expect(result.current.working).toBeNull();
    });
    expect(result.current.blockIdFor("u2")).toBe("b1");

    // Unblock: by the block's ID.
    act(() => {
      void result.current.change("unblock", ben);
    });
    expect(result.current.working).toBe("Unblocking…");
    await waitFor(() => {
      expect(result.current.working).toBeNull();
    });
    expect(result.current.blockIdFor("u2")).toBeNull();

    // A refused change reports why and keeps the list; the next attempt clears the report.
    act(() => {
      void result.current.change("block", ben);
    });
    await waitFor(() => {
      expect(result.current.error).toBe("Couldn’t block. Reload the page.");
    });
    expect(result.current.status).toBe("ready");
    act(() => {
      void result.current.change("block", ben);
    });
    expect(result.current.error).toBeNull();

    // A list that cannot be reloaded after a change is failed, not ready.
    retry.resolve(jsonResponse(201, { blockId: "b1" }));
    await waitFor(() => {
      expect(result.current.status).toBe("failed");
    });
    expect(result.current.working).toBeNull();

    // The next change recovers it.
    act(() => {
      void result.current.change("block", ben);
    });
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    expect(result.current.blockIdFor("u2")).toBe("b1");

    // Joining an account reloads the list.
    act(() => {
      setSessionSource(SIGNED_IN);
    });
    await act(async () => {
      await addDeviceUserToAccount();
    });
    await waitFor(() => {
      expect(result.current.blockIdFor("u3")).toBe("b2");
    });

    // Sign-out drops the list at once, then the new user's list replaces it.
    act(() => {
      setSessionSource(SIGNED_OUT);
    });
    expect(result.current.status).toBe("loading");
    expect(result.current.blockIdFor("u2")).toBeNull();
    afterSignOut.resolve(listOf("u4"));
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    expect(result.current.blockIdFor("u4")).toBe("b1");
    expect(calls(fetchMock)).toEqual([
      "GET /api/users/me/blocks",
      "POST /api/users/me/blocks",
      "GET /api/users/me/blocks",
      "DELETE /api/users/me/blocks/b1",
      "GET /api/users/me/blocks",
      "POST /api/users/me/blocks",
      "POST /api/users/me/blocks",
      "GET /api/users/me/blocks",
      "POST /api/users/me/blocks",
      "GET /api/users/me/blocks",
      "PUT /api/users/me/account",
      "GET /api/users/me/blocks",
      "GET /api/users/me/blocks",
    ]);
  });

  // Pins that an overtaken reply is dropped and that a reply after unmount is ignored without a
  // warning; without it a slow reply would put an old user's blocks on screen.
  it("ignores a reply that a newer request has overtaken, and one that arrives after unmount", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const slow = Promise.withResolvers<Response>();
    const late = Promise.withResolvers<Response>();
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockReturnValueOnce(slow.promise)
        .mockResolvedValueOnce(listOf("u3"))
        .mockReturnValueOnce(late.promise),
    );
    const { result, unmount } = renderHook(() => useBlocks(), { wrapper });

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(1);
    });
    act(() => {
      result.current.authorsSeen(["a1"]);
    });
    await waitFor(() => {
      expect(result.current.blockIdFor("u3")).toBe("b1");
    });
    await act(async () => {
      slow.resolve(listOf("u2"));
      await slow.promise;
    });
    expect(result.current.blockIdFor("u2")).toBeNull();
    expect(result.current.blockIdFor("u3")).toBe("b1");

    act(() => {
      result.current.authorsSeen(["a2"]);
    });
    unmount();
    await act(async () => {
      late.resolve(listOf("u2"));
      await late.promise;
    });

    expect(result.current.blockIdFor("u2")).toBeNull();
    expect(error).not.toHaveBeenCalled();
  });
});

describe("an author the page shows", () => {
  // Pins the rule: a merge can change a blocked author's ID with no event on this
  // client. Without it Ben's passages show in full under his account ID, and the menu offers
  // "Block" again, until the page reloads.
  it("is vouched for only by a list fetched after the page first showed them", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(listOf(ben))
      .mockResolvedValueOnce(listOf(ben))
      .mockResolvedValueOnce(listOf("u9"));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useBlocks(), { wrapper });
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });

    // Ben, anonymous, is shown and blocked.
    act(() => {
      result.current.authorsSeen([ben]);
    });
    await waitFor(() => {
      expect(result.current.vouchesFor(ben)).toBe(true);
    });
    expect(result.current.blockIdFor(ben)).toBe("b1");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Ben signs in and the merge gives him the account's ID, which the list does not hold yet.
    // Authors already vouched for do not cause another fetch.
    act(() => {
      result.current.authorsSeen([ben]);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    act(() => {
      result.current.authorsSeen([ben, "u9"]);
    });
    expect(result.current.vouchesFor("u9")).toBe(false);
    await waitFor(() => {
      expect(result.current.vouchesFor("u9")).toBe(true);
    });
    expect(result.current.blockIdFor("u9")).toBe("b1");
    expect(result.current.blockIdFor(ben)).toBeNull();
  });

  it("is no longer vouched for once the account signs in, until the merge reloads the list", async () => {
    const afterMerge = Promise.withResolvers<Response>();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(listOf())
      .mockResolvedValueOnce(noContentResponse())
      .mockReturnValueOnce(afterMerge.promise);
    vi.stubGlobal("fetch", fetchMock);
    setSessionSource(SIGNED_OUT);
    const { result } = renderHook(() => useBlocks(), { wrapper });
    act(() => {
      result.current.authorsSeen([ben]);
    });
    await waitFor(() => {
      expect(result.current.vouchesFor(ben)).toBe(true);
    });

    act(() => {
      setSessionSource(SIGNED_IN);
    });

    expect(result.current.status).toBe("loading");
    expect(result.current.vouchesFor(ben)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await addDeviceUserToAccount();
    });
    afterMerge.resolve(listOf(ben));
    await waitFor(() => {
      expect(result.current.blockIdFor(ben)).toBe("b1");
    });
    expect(result.current.vouchesFor(ben)).toBe(true);
  });

  it("fetches the list once for authors shown in the same commit", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(listOf());
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useBlocks(), { wrapper });

    act(() => {
      result.current.authorsSeen(["u1"]);
      result.current.authorsSeen(["u2"]);
    });
    await waitFor(() => {
      expect(result.current.vouchesFor("u2")).toBe(true);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.vouchesFor("u1")).toBe(true);
  });
});

describe("a signed-in session", () => {
  // Pins that nothing shows until the device's blocks are in the account: the account's own list lacks
  // them, so a page that loads during the merge would show a blocked author's text.
  it("holds every reload until the merge succeeds", async () => {
    const { fetchMock, result } = openSignedOut(listOf(ben), noContentResponse(), listOf(ben));
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });

    act(() => {
      setSessionSource(SIGNED_IN);
      result.current.authorsSeen([ben]);
    });
    await act(async () => Promise.resolve());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("loading");

    await act(async () => {
      await addDeviceUserToAccount();
    });
    await waitFor(() => {
      expect(result.current.blockIdFor(ben)).toBe("b1");
    });
    expect(result.current.vouchesFor(ben)).toBe(true);
  });

  // Pins that a list asked for as the anonymous user does not count as the account's.
  it("ignores a reply to a request that went out before it", async () => {
    const anonymousList = Promise.withResolvers<Response>();
    const { fetchMock, result } = openSignedOut(anonymousList.promise);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    act(() => {
      setSessionSource(SIGNED_IN);
    });
    await act(async () => {
      anonymousList.resolve(listOf());
      await anonymousList.promise;
    });

    expect(result.current.status).toBe("loading");
  });

  // Pins that a merge that fails hides everyone until it is done, and that a retry does the merge
  // again: loading only the list would find an account without the device's blocks.
  it("fails when the merge fails, and merges again when asked to try again", async () => {
    const { fetchMock, result } = openSignedOut(
      listOf(ben),
      jsonResponse(500, { error: "internal" }),
      noContentResponse(),
      listOf(ben),
    );
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    act(() => {
      setSessionSource(SIGNED_IN);
    });
    await act(async () => {
      await addDeviceUserToAccount();
    });
    expect(result.current.status).toBe("failed");

    act(() => {
      result.current.authorsSeen([ben]);
    });
    await act(async () => Promise.resolve());
    expect(result.current.status).toBe("failed");

    act(() => {
      result.current.tryAgain();
      result.current.tryAgain();
    });
    expect(result.current).toMatchObject({ status: "failed", retrying: true });
    await waitFor(() => {
      expect(result.current).toMatchObject({ status: "ready", retrying: false });
    });
    expect(result.current.blockIdFor(ben)).toBe("b1");
    expect(calls(fetchMock)).toEqual([
      "GET /api/users/me/blocks",
      "PUT /api/users/me/account",
      "PUT /api/users/me/account",
      "GET /api/users/me/blocks",
    ]);
  });

  it("counts a merge that never settles as failed, merges again on request, and takes a late success", async () => {
    vi.useFakeTimers();
    const merge = Promise.withResolvers<Response>();
    const retry = Promise.withResolvers<Response>();
    const { fetchMock, result } = openSignedOut(
      listOf(),
      merge.promise,
      retry.promise,
      listOf(ben),
    );
    await act(async () => vi.advanceTimersByTimeAsync(0));
    act(() => {
      setSessionSource(SIGNED_IN);
      void addDeviceUserToAccount();
    });

    await act(async () => vi.advanceTimersByTimeAsync(ADD_DEVICE_USER_LIMIT_MS - 1));
    expect(result.current.status).toBe("loading");
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(result.current.status).toBe("failed");

    act(() => {
      result.current.tryAgain();
    });
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(calls(fetchMock).slice(1)).toEqual([
      "PUT /api/users/me/account",
      "PUT /api/users/me/account",
    ]);

    merge.resolve(noContentResponse());
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(result.current.blockIdFor(ben)).toBe("b1");
  });

  // Pins that a session that ends elsewhere, in another tab or revoked, does not leave the list held.
  it("loads the anonymous user's list once the session ends, even after a failed merge", async () => {
    const { result } = openSignedOut(
      listOf(),
      jsonResponse(500, { error: "internal" }),
      listOf("u4"),
    );
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    act(() => {
      setSessionSource(SIGNED_IN);
    });
    await act(async () => {
      await addDeviceUserToAccount();
    });
    expect(result.current.status).toBe("failed");

    act(() => {
      setSessionSource({ ...SIGNED_OUT, isLoaded: false });
      setSessionSource(SIGNED_OUT);
    });

    expect(result.current.status).toBe("loading");
    await waitFor(() => {
      expect(result.current.blockIdFor("u4")).toBe("b1");
    });
  });

  // Pins that a merge for one account does not vouch for the next one's list.
  it("waits for its own merge, not one that an earlier session asked for", async () => {
    const firstMerge = Promise.withResolvers<Response>();
    const { fetchMock, result } = openSignedOut(
      listOf(),
      firstMerge.promise,
      listOf(),
      noContentResponse(),
      listOf(ben),
    );
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    act(() => {
      setSessionSource(SIGNED_IN);
    });
    const first = addDeviceUserToAccount();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    act(() => {
      setSessionSource(SIGNED_OUT);
    });
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    act(() => {
      setSessionSource(SIGNED_IN);
    });

    await act(async () => {
      firstMerge.resolve(noContentResponse());
      await first;
    });
    expect(result.current.status).toBe("loading");
    expect(fetchMock).toHaveBeenCalledTimes(3);

    await act(async () => {
      await addDeviceUserToAccount();
    });
    await waitFor(() => {
      expect(result.current.blockIdFor(ben)).toBe("b1");
    });
  });

  // Pins that a block made while the list is failed shows as made: the menu reads the list, so without
  // the merge it would go on offering "Block".
  it("merges and loads the list after a block made while the list is failed", async () => {
    const { result } = openSignedOut(
      listOf(),
      jsonResponse(500, { error: "internal" }),
      jsonResponse(201, { blockId: "b1" }),
      noContentResponse(),
      listOf(ben),
    );
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    act(() => {
      setSessionSource(SIGNED_IN);
    });
    await act(async () => {
      await addDeviceUserToAccount();
    });

    act(() => {
      void result.current.change("block", ben);
    });
    await waitFor(() => {
      expect(result.current.working).toBeNull();
    });

    expect(result.current).toMatchObject({ status: "ready", error: null });
    expect(result.current.blockIdFor(ben)).toBe("b1");
  });

  // Pins that the list a session has is not thrown away by a later merge that fails, such as the one the
  // sign-in page asks for.
  // Pins that a blocked author stays hidden when Clerk cannot give a token for a fetch that a new author
  // causes. Sent without one, the request would be answered with the empty list of an anonymous reader.
  it.each([
    ["has no token", { ...SIGNED_IN, getToken: () => Promise.resolve(null) }],
    ["fails", { ...SIGNED_IN, getToken: () => Promise.reject(new Error("offline")) }],
  ])("fails, and never loads as anonymous, when Clerk %s", async (_what, later) => {
    const { fetchMock, result } = openSignedOut(listOf(), noContentResponse(), listOf(ben));
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    act(() => {
      setSessionSource(SIGNED_IN);
    });
    await act(async () => {
      await addDeviceUserToAccount();
    });
    await waitFor(() => {
      expect(result.current.blockIdFor(ben)).toBe("b1");
    });

    act(() => {
      setSessionSource(later);
      result.current.authorsSeen([ben, "u9"]);
    });

    await waitFor(() => {
      expect(result.current.status).toBe("failed");
    });
    expect(result.current.blockIdFor(ben)).toBe("b1");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("keeps its list when a merge fails after one has succeeded", async () => {
    const { result } = openSignedOut(
      listOf(),
      noContentResponse(),
      listOf(ben),
      jsonResponse(500, { error: "internal" }),
    );
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    act(() => {
      setSessionSource(SIGNED_IN);
    });
    await act(async () => {
      await addDeviceUserToAccount();
    });
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });

    await act(async () => {
      await addDeviceUserToAccount();
    });

    expect(result.current.status).toBe("ready");
  });
});

// Pins the ways a session arrives that no change from signed out to signed in announces. Clerk's web
// form ends with a page load. Without the hold, the account's list, which lacks the blocks made on this
// device, would show a blocked author's text.
describe("a session that Clerk reports", () => {
  it.each([
    ["on a page load", [undefined, clerkSession], 0],
    ["after signing in through a session that loads", [null, undefined, clerkSession], 1],
  ])("holds the list %s until the merge succeeds", async (_name, reports, anonymousLists) => {
    const anonymous = Array.from({ length: anonymousLists }, () => listOf());
    const { fetchMock, clerkSays } = openWithClerk(
      ...anonymous,
      jsonResponse(500, { error: "internal" }),
      noContentResponse(),
      listOf(ben),
    );
    const { result } = renderHook(() => useBlocks(), { wrapper });
    const [first, ...later] = reports;
    clerkSays(first);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(anonymousLists);
    });

    for (const report of later) {
      clerkSays(report);
    }

    expect(result.current.status).toBe("loading");
    await waitFor(() => {
      expect(result.current.status).toBe("failed");
    });
    expect(fetchMock).toHaveBeenCalledTimes(anonymousLists + 1);

    act(() => {
      result.current.tryAgain();
    });
    await waitFor(() => {
      expect(result.current.blockIdFor(ben)).toBe("b1");
    });
  });

  // Pins that the hold does not depend on the list being there first: the page may mount once Clerk has
  // answered.
  it("holds a list that starts after the session appeared", async () => {
    const { fetchMock, clerkSays } = openWithClerk(jsonResponse(500, { error: "internal" }));
    clerkSays(clerkSession);

    const { result } = renderHook(() => useBlocks(), { wrapper });

    await waitFor(() => {
      expect(result.current.status).toBe("failed");
    });
    expect(calls(fetchMock)).toEqual(["PUT /api/users/me/account"]);
  });
});

describe("a list that does not load", () => {
  // Pins that a page never waits for ever: without the limit it would stay on its spinner.
  it("counts as failed after the limit, whatever arrives later", async () => {
    vi.useFakeTimers();
    const late = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockReturnValueOnce(late.promise));
    const { result } = renderHook(() => useBlocks(), { wrapper });

    await act(async () => vi.advanceTimersByTimeAsync(BLOCKS_WAIT_LIMIT_MS - 1));
    expect(result.current.status).toBe("loading");
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(result.current.status).toBe("failed");

    late.resolve(listOf());
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(result.current.status).toBe("failed");
  });

  it("loads again once when asked twice, and says so until the reply arrives", async () => {
    const retry = Promise.withResolvers<Response>();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockReturnValueOnce(retry.promise);
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useBlocks(), { wrapper });
    await waitFor(() => {
      expect(result.current.status).toBe("failed");
    });

    act(() => {
      result.current.tryAgain();
      result.current.tryAgain();
    });
    expect(result.current).toMatchObject({ status: "failed", retrying: true });
    retry.resolve(listOf(ben));

    await waitFor(() => {
      expect(result.current).toMatchObject({ status: "ready", retrying: false });
    });
    expect(result.current.blockIdFor(ben)).toBe("b1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  // Pins that the page stays as it is, notice and stand-ins alike, while the app itself loads the list
  // again for an author who has just appeared.
  it("stays failed while a new author's list loads", async () => {
    const reload = Promise.withResolvers<Response>();
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockRejectedValueOnce(new TypeError("offline"))
        .mockReturnValueOnce(reload.promise),
    );
    const { result } = renderHook(() => useBlocks(), { wrapper });
    await waitFor(() => {
      expect(result.current.status).toBe("failed");
    });

    act(() => {
      result.current.authorsSeen([ben]);
    });
    await act(async () => Promise.resolve());
    expect(result.current).toMatchObject({ status: "failed", reloading: true, retrying: false });

    reload.resolve(listOf(ben));
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
  });
});
