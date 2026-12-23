import { afterEach, describe, expect, it, vi } from "vitest";

import type { StorySummary } from "../../shared/api";
import { jsonResponse } from "../testing/testFixtures";
import { createMyStories } from "./myStories";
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

/** The pages a test opened. One left open would hear the next test's session end. */
const openPages = new Set<() => void>();

afterEach(() => {
  for (const close of openPages) {
    close();
  }
  openPages.clear();
  vi.unstubAllGlobals();
});

const story: StorySummary = {
  id: "abc12",
  opening: "The lighthouse keeper found a letter.",
  openingAuthorId: "u1",
  holderName: null,
  isMyTurn: false,
  endsAt: null,
  writerCount: 1,
};

function stubReplies() {
  const replies: ((response: Response) => void)[] = [];
  vi.stubGlobal(
    "fetch",
    () =>
      new Promise<Response>((resolve) => {
        replies.push(resolve);
      }),
  );

  return replies;
}

function openPage() {
  const authorsSeen = vi.fn<(userIds: readonly string[]) => void>();
  const returned = new Set<() => void>();
  const stories = createMyStories({
    authorsSeen,
    onReturn: (listener) => {
      returned.add(listener);

      return () => {
        returned.delete(listener);
      };
    },
  });
  const close = stories.subscribe(() => undefined);
  openPages.add(close);

  return { stories, authorsSeen, returned, close };
}

describe("createMyStories", () => {
  it("starts loading, then holds the stories", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(jsonResponse(200, { stories: [story], nextCursor: null })),
    );
    const { stories } = openPage();
    expect(stories.getSnapshot().load).toEqual({ type: "loading" });

    await vi.waitFor(() => {
      expect(stories.getSnapshot().load).toEqual({
        type: "loaded",
        stories: [story],
        nextCursor: null,
      });
    });
  });

  it("reports a failed load", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(jsonResponse(500, { error: "internal_error" })));
    const { stories } = openPage();

    await vi.waitFor(() => {
      expect(stories.getSnapshot().load.type).toBe("failed");
    });
  });

  it("goes back to loading on reload, then shows the new result", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(500, { error: "internal_error" }))
      .mockResolvedValueOnce(jsonResponse(200, { stories: [story], nextCursor: null }));
    vi.stubGlobal("fetch", fetchMock);
    const { stories } = openPage();
    await vi.waitFor(() => {
      expect(stories.getSnapshot().load.type).toBe("failed");
    });

    stories.reload();
    expect(stories.getSnapshot().load).toEqual({ type: "loading" });

    await vi.waitFor(() => {
      expect(stories.getSnapshot().load).toEqual({
        type: "loaded",
        stories: [story],
        nextCursor: null,
      });
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("refetches without going back to loading when a device user has been added to the account", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, { stories: [], nextCursor: null }))
      .mockResolvedValueOnce(jsonResponse(200, { stories: [story], nextCursor: null }));
    vi.stubGlobal("fetch", fetchMock);
    const { stories } = openPage();
    await vi.waitFor(() => {
      expect(stories.getSnapshot().load).toEqual({ type: "loaded", stories: [], nextCursor: null });
    });

    added.listener?.();
    expect(stories.getSnapshot().load).toEqual({ type: "loaded", stories: [], nextCursor: null });

    await vi.waitFor(() => {
      expect(stories.getSnapshot().load).toEqual({
        type: "loaded",
        stories: [story],
        nextCursor: null,
      });
    });
  });

  it("stops listening for added device users when the page closes", () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(jsonResponse(200, { stories: [], nextCursor: null })),
    );
    const { close, returned } = openPage();

    close();

    expect(added.listener).toBeNull();
    expect(returned.size).toBe(0);
  });

  // Pins that coming back to the page fetches the list again: the story that covered it may have
  // changed whose turn it is.
  it("goes back to loading and fetches again when the reader returns", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, { stories: [], nextCursor: null }))
      .mockResolvedValueOnce(jsonResponse(200, { stories: [story], nextCursor: null }));
    vi.stubGlobal("fetch", fetchMock);
    const { stories, returned } = openPage();
    await vi.waitFor(() => {
      expect(stories.getSnapshot().load.type).toBe("loaded");
    });

    for (const listener of returned) {
      listener();
    }
    expect(stories.getSnapshot().load).toEqual({ type: "loading" });

    await vi.waitFor(() => {
      expect(stories.getSnapshot().load).toMatchObject({ stories: [story] });
    });
  });

  // Pins that a blocked author's opening can't show on the word of a list of blocks that predates
  // it: the authors are reported before the page can render them.
  it("reports each page's opening authors before the page shows it", async () => {
    const second: StorySummary = { ...story, id: "def34", openingAuthorId: "u2" };
    const mine: StorySummary = {
      ...story,
      id: "jkl78",
      openingAuthorId: "u9",
      openingIsMine: true,
    };
    const unknown: StorySummary = { ...story, id: "ghi56", openingAuthorId: undefined };
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          jsonResponse(200, { stories: [story, mine, unknown], nextCursor: "c1" }),
        )
        .mockResolvedValueOnce(jsonResponse(200, { stories: [second], nextCursor: null })),
    );
    const { stories, authorsSeen } = openPage();
    const shownWhenReported: string[] = [];
    authorsSeen.mockImplementation(() => {
      const { load } = stories.getSnapshot();
      shownWhenReported.push(load.type === "loaded" ? load.stories.length.toString() : load.type);
    });

    await vi.waitFor(() => {
      expect(stories.getSnapshot().load.type).toBe("loaded");
    });
    stories.loadMore();
    await vi.waitFor(() => {
      expect(stories.getSnapshot().load).toMatchObject({ nextCursor: null });
    });

    expect(authorsSeen.mock.calls).toEqual([[["u1"]], [["u1", "u2"]]]);
    expect(shownWhenReported).toEqual(["loading", "3"]);
  });

  it("reports the authors again only when they change", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, { stories: [story], nextCursor: null }))
        .mockResolvedValueOnce(jsonResponse(200, { stories: [story], nextCursor: "c1" })),
    );
    const { stories, authorsSeen } = openPage();
    await vi.waitFor(() => {
      expect(stories.getSnapshot().load.type).toBe("loaded");
    });

    added.listener?.();
    await vi.waitFor(() => {
      expect(stories.getSnapshot().load).toMatchObject({ nextCursor: "c1" });
    });

    expect(authorsSeen).toHaveBeenCalledOnce();
  });

  describe("loadMore", () => {
    const second: StorySummary = { ...story, id: "def34" };

    it("appends the next page and takes its cursor", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, { stories: [story], nextCursor: "c1" }))
        .mockResolvedValueOnce(jsonResponse(200, { stories: [second], nextCursor: null }));
      vi.stubGlobal("fetch", fetchMock);
      const { stories } = openPage();
      await vi.waitFor(() => {
        expect(stories.getSnapshot().load.type).toBe("loaded");
      });

      stories.loadMore();
      expect(stories.getSnapshot().moreStatus).toBe("loading");

      await vi.waitFor(() => {
        expect(stories.getSnapshot().load).toEqual({
          type: "loaded",
          stories: [story, second],
          nextCursor: null,
        });
      });
      expect(stories.getSnapshot().moreStatus).toBe("idle");
      expect(fetchMock).toHaveBeenLastCalledWith("/api/stories?cursor=c1", expect.anything());
    });

    it("keeps the list and reports a failed page, then tries the same page again", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, { stories: [story], nextCursor: "c1" }))
        .mockResolvedValueOnce(jsonResponse(500, { error: "internal_error" }))
        .mockResolvedValueOnce(jsonResponse(200, { stories: [second], nextCursor: null }));
      vi.stubGlobal("fetch", fetchMock);
      const { stories } = openPage();
      await vi.waitFor(() => {
        expect(stories.getSnapshot().load.type).toBe("loaded");
      });

      stories.loadMore();
      await vi.waitFor(() => {
        expect(stories.getSnapshot().moreStatus).toBe("failed");
      });
      expect(stories.getSnapshot().load).toEqual({
        type: "loaded",
        stories: [story],
        nextCursor: "c1",
      });

      stories.loadMore();
      await vi.waitFor(() => {
        expect(stories.getSnapshot().load).toMatchObject({ stories: [story, second] });
      });
      expect(fetchMock).toHaveBeenLastCalledWith("/api/stories?cursor=c1", expect.anything());
    });

    // Pins that the button works for a page that opens the list again: the request it was showing
    // as on its way was dropped with the page that sent it.
    it("is ready again when the page opens again while a page was on its way", async () => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn<typeof fetch>()
          .mockResolvedValueOnce(jsonResponse(200, { stories: [story], nextCursor: "c1" }))
          .mockReturnValue(new Promise(() => undefined)),
      );
      const { stories, close } = openPage();
      await vi.waitFor(() => {
        expect(stories.getSnapshot().load.type).toBe("loaded");
      });
      stories.loadMore();
      close();

      openPages.add(stories.subscribe(() => undefined));

      expect(stories.getSnapshot().moreStatus).toBe("idle");
    });

    it("does nothing on the last page", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValue(jsonResponse(200, { stories: [story], nextCursor: null }));
      vi.stubGlobal("fetch", fetchMock);
      const { stories } = openPage();
      await vi.waitFor(() => {
        expect(stories.getSnapshot().load.type).toBe("loaded");
      });

      stories.loadMore();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(stories.getSnapshot().moreStatus).toBe("idle");
    });

    it("drops a page that a reload has overtaken", async () => {
      const replies = stubReplies();
      const { stories } = openPage();
      await vi.waitFor(() => {
        expect(replies).toHaveLength(1);
      });
      replies[0]?.(jsonResponse(200, { stories: [story], nextCursor: "c1" }));
      await Promise.resolve();
      await vi.waitFor(() => {
        expect(stories.getSnapshot().load.type).toBe("loaded");
      });
      stories.loadMore();
      await vi.waitFor(() => {
        expect(replies).toHaveLength(2);
      });
      stories.reload();
      await vi.waitFor(() => {
        expect(replies).toHaveLength(3);
      });

      replies[2]?.(jsonResponse(200, { stories: [story], nextCursor: null }));
      await Promise.resolve();
      replies[1]?.(jsonResponse(200, { stories: [second], nextCursor: null }));
      await vi.waitFor(() => {
        expect(stories.getSnapshot().load.type).toBe("loaded");
      });
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(stories.getSnapshot().load).toEqual({
        type: "loaded",
        stories: [story],
        nextCursor: null,
      });
    });
  });

  it("drops the reply of a request that a reload has overtaken", async () => {
    const replies = stubReplies();
    const { stories } = openPage();
    await vi.waitFor(() => {
      expect(replies).toHaveLength(1);
    });
    stories.reload();
    await vi.waitFor(() => {
      expect(replies).toHaveLength(2);
    });

    replies[1]?.(jsonResponse(200, { stories: [story], nextCursor: null }));
    await Promise.resolve();
    await vi.waitFor(() => {
      expect(stories.getSnapshot().load.type).toBe("loaded");
    });
    replies[0]?.(jsonResponse(200, { stories: [], nextCursor: null }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(stories.getSnapshot().load).toEqual({
      type: "loaded",
      stories: [story],
      nextCursor: null,
    });
  });

  // Pins that a sign-out in another tab takes the account's openings off the page at once.
  it("goes back to loading and fetches again when the session ends", async () => {
    const signedIn: SessionSource = {
      isLoaded: true,
      isSignedIn: true,
      getToken: () => Promise.resolve("jwt"),
    };
    setSessionSource(signedIn);
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, { stories: [story], nextCursor: null }))
      .mockResolvedValue(jsonResponse(200, { stories: [], nextCursor: null }));
    vi.stubGlobal("fetch", fetchMock);
    const { stories, close } = openPage();
    await vi.waitFor(() => {
      expect(stories.getSnapshot().load).toMatchObject({ type: "loaded", stories: [story] });
    });

    setSessionSource({ ...signedIn, isSignedIn: false });
    expect(stories.getSnapshot().load).toEqual({ type: "loading" });
    await vi.waitFor(() => {
      expect(stories.getSnapshot().load).toMatchObject({ type: "loaded", stories: [] });
    });

    close();
    setSessionSource(signedIn);
    setSessionSource(null);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
