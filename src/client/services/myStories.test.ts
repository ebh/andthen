import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StorySummary } from "../../shared/api";
import { MY_STORIES_DEFAULT_LIMIT } from "../../shared/validation";
import { jsonResponse } from "../testing/testFixtures";
import { dropKeptValues } from "./keptValue";
import { createMyStories, keptStories, type LoadedStories } from "./myStories";
import { createOwnName, keptName } from "./ownName";
import { STORY_WAIT_LIMIT_MS } from "./requestLimit";
import { setSessionSource, type SessionSource } from "./sessionToken";

const added = vi.hoisted((): { listener: (() => void) | null } => ({ listener: null }));

const started = vi.hoisted(() => new Set<() => void>());
vi.mock("./storyStart", () => ({
  onStoryStarted: (listener: () => void) => {
    started.add(listener);

    return () => started.delete(listener);
  },
}));

vi.mock("./account", () => ({
  onDeviceUserAdded: (listener: () => void) => {
    added.listener = listener;

    return () => {
      added.listener = null;
    };
  },
}));

// Listens to the browser, which a Node test has none of. loadRetry.jsdom.test.ts covers it.
// The page is hidden unless a test is about loading again by itself, which would race with the rest.
const app = vi.hoisted(() => ({ hidden: true }));
vi.mock("../platform/platformRetryChance", () => ({
  isAppHidden: () => app.hidden,
  onRetryChance: () => () => undefined,
}));

const failing = () => Promise.resolve(jsonResponse(500, { error: "internal_error" }));

/** The pages a test opened. One left open would hear the next test's session end. */
const openPages = new Set<() => void>();

afterEach(() => {
  app.hidden = true;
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

async function openCoveredPage(nextCursor: string | null = null) {
  keptStories.keep({ type: "loaded", stories: [story], nextCursor });
  const replies = stubReplies();
  const page = openPage();
  await vi.waitFor(() => {
    expect(replies).toHaveLength(1);
  });

  return { ...page, replies };
}

async function openLoadedPage() {
  const replies = stubReplies();
  const page = openPage();
  await vi.waitFor(() => {
    expect(replies).toHaveLength(1);
  });
  replies[0]?.(jsonResponse(200, { stories: [story], nextCursor: null }));
  await vi.waitFor(() => {
    expect(page.stories.getSnapshot().load.type).toBe("loaded");
  });

  return { ...page, replies };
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

  it("shows the last list at once when the page opens again, then the new one", async () => {
    const newer = { ...story, isMyTurn: true };
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, { stories: [story], nextCursor: "c1" }))
        .mockResolvedValueOnce(jsonResponse(500, { error: "internal_error" }))
        .mockResolvedValueOnce(jsonResponse(200, { stories: [newer], nextCursor: null })),
    );
    const last = { type: "loaded", stories: [story], nextCursor: "c1" };
    const first = openPage();
    await vi.waitFor(() => {
      expect(first.stories.getSnapshot().load).toEqual(last);
    });
    // A failure is not worth keeping: the page after it goes back to what did load.
    first.stories.reload();
    await vi.waitFor(() => {
      expect(first.stories.getSnapshot().load.type).toBe("failed");
    });
    first.close();

    const { stories } = openPage();

    expect(stories.getSnapshot()).toEqual({ load: last, moreStatus: "idle", refresh: "ok" });
    await vi.waitFor(() => {
      expect(stories.getSnapshot().load).toEqual({
        type: "loaded",
        stories: [newer],
        nextCursor: null,
      });
    });
  });

  it("keeps the pages its reader had asked for when the page opens again", async () => {
    const stories = ["abc21", "abc22", "abc23"].map((id) => Object.assign({}, story, { id }));
    const [one, two, three] = stories;
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, { stories: [one], nextCursor: "c1" }))
      .mockResolvedValueOnce(jsonResponse(200, { stories: [two], nextCursor: "c2" }))
      .mockResolvedValueOnce(jsonResponse(200, { stories: [two], nextCursor: "c3" }))
      .mockResolvedValueOnce(jsonResponse(200, { stories: [three], nextCursor: "c4" }));
    vi.stubGlobal("fetch", fetchMock);
    const first = openPage();
    await vi.waitFor(() => {
      expect(first.stories.getSnapshot().load.type).toBe("loaded");
    });
    first.stories.loadMore();
    await vi.waitFor(() => {
      expect(first.stories.getSnapshot().load).toMatchObject({ stories: [one, two] });
    });
    first.close();

    const second = openPage();

    expect(second.stories.getSnapshot().load).toMatchObject({ stories: [one, two] });
    await vi.waitFor(() => {
      expect(second.stories.getSnapshot().load).toEqual({
        type: "loaded",
        stories: [two, three],
        nextCursor: "c4",
      });
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/stories?cursor=c3", expect.anything());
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

  // Pins that a story that started after its writer came back here still reaches the list.
  it("fetches again in place when a story has started, while the page is open", async () => {
    const { stories, close } = await openCoveredPage();
    const requests = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        jsonResponse(200, { stories: [story, { ...story, id: "new12" }], nextCursor: null }),
      ),
    );
    vi.stubGlobal("fetch", requests);

    for (const tell of started) {
      tell();
    }
    await vi.waitFor(() => {
      expect(stories.getSnapshot().load).toMatchObject({ stories: [{}, { id: "new12" }] });
    });

    close();
    expect(started.size).toBe(0);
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
  it("fetches again in place when the reader returns", async () => {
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
    expect(stories.getSnapshot().load).toEqual({ type: "loaded", stories: [], nextCursor: null });

    await vi.waitFor(() => {
      expect(stories.getSnapshot().load).toMatchObject({ stories: [story] });
    });
  });

  // Pins that a home page left open under a story, as in the store apps, doesn't still say "Your turn"
  // for a turn just taken.
  it("shows what the story page kept as soon as the reader returns", async () => {
    const replies = stubReplies();
    const { stories, returned } = openPage();
    await vi.waitFor(() => {
      expect(replies).toHaveLength(1);
    });
    replies[0]?.(jsonResponse(200, { stories: [story], nextCursor: null }));
    await vi.waitFor(() => {
      expect(stories.getSnapshot().load.type).toBe("loaded");
    });
    const changed: StorySummary = { ...story, writerCount: 2 };
    keptStories.keep({ type: "loaded", stories: [changed], nextCursor: null });

    returned.forEach((listener) => {
      listener();
    });

    expect(stories.getSnapshot().load).toMatchObject({ stories: [changed] });
  });

  it("keeps the list when it can't be fetched again", async () => {
    const replies = stubReplies();
    const { stories, returned } = openPage();
    await vi.waitFor(() => {
      expect(replies).toHaveLength(1);
    });
    replies[0]?.(jsonResponse(200, { stories: [story], nextCursor: "c1" }));
    await vi.waitFor(() => {
      expect(stories.getSnapshot().load.type).toBe("loaded");
    });

    returned.forEach((listener) => {
      listener();
    });
    await vi.waitFor(() => {
      expect(replies).toHaveLength(2);
    });
    replies[1]?.(jsonResponse(500, { error: "internal_error" }));
    // "Show more" waits for the refetch, so its request says that the refetch is over.
    stories.loadMore();
    await vi.waitFor(() => {
      expect(replies).toHaveLength(3);
    });

    expect(stories.getSnapshot()).toMatchObject({
      load: { type: "loaded", stories: [story], nextCursor: "c1" },
      refresh: "retrying",
    });

    returned.forEach((listener) => {
      listener();
    });
    await vi.waitFor(() => {
      expect(replies).toHaveLength(4);
    });
    replies[3]?.(jsonResponse(200, { stories: [story], nextCursor: null }));
    await vi.waitFor(() => {
      expect(stories.getSnapshot().refresh).toBe("ok");
    });
  });

  // Pins that someone told they are signed out doesn't come back to that account's list.
  it("drops the list when the server refuses the session", async () => {
    keptStories.keep({ type: "loaded", stories: [story], nextCursor: "c1" });
    keptName.keep({ type: "loaded", displayName: "Ana" });
    vi.stubGlobal("fetch", () =>
      Promise.resolve(jsonResponse(401, { error: "invalid_session_token" })),
    );

    const { stories } = openPage();

    await vi.waitFor(() => {
      expect(stories.getSnapshot()).toMatchObject({
        load: { type: "failed" },
        moreStatus: "idle",
        refresh: "ok",
      });
    });
    expect(keptStories.get()).toBeNull();
    expect(keptName.get()).toBeNull();
  });

  // Pins that a home page left open under a story, as in the store apps, doesn't go on showing an
  // account's list once the story has been told that its session is refused.
  describe("once a story that covers the page hears that the session is refused", () => {
    it("shows loading at once, and still does when the reader returns", async () => {
      const { stories, returned, replies } = await openLoadedPage();

      dropKeptValues();
      expect(stories.getSnapshot().load).toEqual({ type: "loading" });

      await vi.waitFor(() => {
        expect(replies).toHaveLength(2);
      });
      replies[1]?.(jsonResponse(401, { error: "invalid_session_token" }));
      await vi.waitFor(() => {
        expect(stories.getSnapshot().load.type).toBe("failed");
      });
      returned.forEach((listener) => {
        listener();
      });
      expect(stories.getSnapshot().load).toEqual({ type: "loading" });
    });

    it("drops a reply that was sent for before", async () => {
      const { stories, returned, replies } = await openLoadedPage();
      returned.forEach((listener) => {
        listener();
      });
      await vi.waitFor(() => {
        expect(replies).toHaveLength(2);
      });

      dropKeptValues();
      replies[1]?.(jsonResponse(200, { stories: [story], nextCursor: null }));
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(stories.getSnapshot().load).toEqual({ type: "loading" });
      expect(keptStories.get()).toBeNull();
    });
  });

  // Pins that the list and the name, which each tell the other, don't ask by turns for ever.
  it("asks no more once its own request and the name's have both been refused", async () => {
    keptStories.keep({ type: "loaded", stories: [story], nextCursor: null });
    keptName.keep({ type: "loaded", displayName: "Ana" });
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(jsonResponse(401, { error: "invalid_session_token" })),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { stories } = openPage();
    const name = createOwnName(() => () => undefined);
    openPages.add(name.subscribe(() => undefined));

    await vi.waitFor(() => {
      expect(stories.getSnapshot().load.type).toBe("failed");
      expect(name.getSnapshot().type).toBe("failed");
    });
    const sent = fetchMock.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(fetchMock).toHaveBeenCalledTimes(sent);
    expect(stories.getSnapshot().load.type).toBe("failed");
    expect(name.getSnapshot().type).toBe("failed");
  });

  // In the store apps the home page stays up under a story, and its requests go on.
  describe("while a story that covers the page changes its own entry", () => {
    const left: LoadedStories = { type: "loaded", stories: [], nextCursor: null };

    it("leaves the change alone when a refetch fails", async () => {
      const { stories, returned, replies } = await openCoveredPage();
      keptStories.keep(left);

      replies[0]?.(jsonResponse(500, { error: "internal_error" }));
      await vi.waitFor(() => {
        expect(stories.getSnapshot().refresh).toBe("retrying");
      });

      expect(keptStories.get()).toEqual(left);
      returned.forEach((listener) => {
        listener();
      });
      expect(stories.getSnapshot().load).toEqual(left);
    });

    it("asks again when the reply was sent for before the change", async () => {
      const { stories, replies } = await openCoveredPage();
      keptStories.keep(left);

      replies[0]?.(jsonResponse(200, { stories: [story], nextCursor: null }));
      await vi.waitFor(() => {
        expect(replies).toHaveLength(2);
      });

      expect(keptStories.get()).toEqual(left);
      expect(stories.getSnapshot().load).toEqual(left);
      const other: StorySummary = { ...story, id: "def34" };
      replies[1]?.(jsonResponse(200, { stories: [other], nextCursor: null }));
      await vi.waitFor(() => {
        expect(stories.getSnapshot().load).toMatchObject({ stories: [other] });
      });
      expect(keptStories.get()).toMatchObject({ stories: [other] });
    });

    it("asks again when the next page comes after the change", async () => {
      const { stories, replies } = await openCoveredPage("c1");
      replies[0]?.(jsonResponse(200, { stories: [story], nextCursor: "c1" }));
      stories.loadMore();
      await vi.waitFor(() => {
        expect(replies).toHaveLength(2);
      });
      keptStories.keep(left);

      const other: StorySummary = { ...story, id: "def34" };
      replies[1]?.(jsonResponse(200, { stories: [other], nextCursor: null }));
      await vi.waitFor(() => {
        expect(replies).toHaveLength(3);
      });

      expect(keptStories.get()).toEqual(left);
      replies[2]?.(jsonResponse(200, { stories: [other], nextCursor: null }));
      await vi.waitFor(() => {
        expect(stories.getSnapshot()).toMatchObject({
          load: { stories: [other] },
          moreStatus: "idle",
        });
      });
    });
  });

  it("asks for a long list in the biggest pages it can", async () => {
    const shown = Array.from({ length: MY_STORIES_DEFAULT_LIMIT + 1 }, (_, index) =>
      Object.assign({}, story, { id: `abc${(index + 10).toString()}` }),
    );
    keptStories.keep({ type: "loaded", stories: shown, nextCursor: null });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(200, { stories: shown, nextCursor: null }));
    vi.stubGlobal("fetch", fetchMock);

    openPage();

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/stories?limit=50", expect.anything());
    });
  });

  // Pins that a long list doesn't lose its end without a word.
  it("keeps the whole list when a later page of it can't be fetched again", async () => {
    const one: StorySummary = { ...story, id: "abc21" };
    const two: StorySummary = { ...story, id: "abc22" };
    keptStories.keep({ type: "loaded", stories: [one, two], nextCursor: "c2" });
    const replies = stubReplies();
    const { stories } = openPage();
    await vi.waitFor(() => {
      expect(replies).toHaveLength(1);
    });

    replies[0]?.(jsonResponse(200, { stories: [{ ...one, writerCount: 5 }], nextCursor: "c1" }));
    await vi.waitFor(() => {
      expect(replies).toHaveLength(2);
    });
    replies[1]?.(jsonResponse(500, { error: "internal_error" }));

    await vi.waitFor(() => {
      expect(stories.getSnapshot()).toEqual({
        load: { type: "loaded", stories: [one, two], nextCursor: "c2" },
        moreStatus: "idle",
        refresh: "retrying",
      });
    });
  });

  describe("after a refetch that failed", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      app.hidden = false;
      keptStories.keep({ type: "loaded", stories: [story], nextCursor: "c1" });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("tries again by itself until one works, in place", async () => {
      const fresh: StorySummary = { ...story, writerCount: 5 };
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockImplementationOnce(failing)
        .mockImplementationOnce(failing)
        .mockResolvedValue(jsonResponse(200, { stories: [fresh], nextCursor: null }));
      vi.stubGlobal("fetch", fetchMock);
      const { stories } = openPage();
      await vi.advanceTimersByTimeAsync(0);
      expect(stories.getSnapshot()).toMatchObject({
        load: { stories: [story] },
        refresh: "retrying",
      });

      await vi.advanceTimersByTimeAsync(10_000);

      expect(stories.getSnapshot()).toMatchObject({ load: { stories: [fresh] }, refresh: "ok" });
      expect(fetchMock).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("doesn't try again for a refusal that would only come again", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValue(jsonResponse(400, { error: "bad_request" }));
      vi.stubGlobal("fetch", fetchMock);
      const { stories } = openPage();

      await vi.advanceTimersByTimeAsync(60_000);

      expect(stories.getSnapshot()).toMatchObject({
        load: { stories: [story] },
        refresh: "failed",
      });
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it("stops trying once the page has gone", async () => {
      const fetchMock = vi.fn<typeof fetch>().mockImplementation(failing);
      vi.stubGlobal("fetch", fetchMock);
      const { close } = openPage();
      await vi.advanceTimersByTimeAsync(0);

      close();
      await vi.advanceTimersByTimeAsync(60_000);

      expect(fetchMock).toHaveBeenCalledOnce();
    });

    // Pins that "Show more" can't wait for ever on a server that takes a request and never answers.
    it("counts one that is never answered as failed, and then shows more", async () => {
      const next: StorySummary = { ...story, id: "def34" };
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockReturnValueOnce(new Promise<Response>(() => undefined))
        .mockResolvedValueOnce(jsonResponse(200, { stories: [next], nextCursor: null }));
      vi.stubGlobal("fetch", fetchMock);
      const { stories } = openPage();
      stories.loadMore();

      await vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS - 1);
      expect(stories.getSnapshot()).toMatchObject({ moreStatus: "loading", refresh: "ok" });
      await vi.advanceTimersByTimeAsync(1);

      expect(stories.getSnapshot()).toMatchObject({
        load: { stories: [story, next] },
        moreStatus: "idle",
        refresh: "retrying",
      });
    });
  });

  it("stops waiting for a next page that is never answered", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        "fetch",
        vi
          .fn<typeof fetch>()
          .mockResolvedValueOnce(jsonResponse(200, { stories: [story], nextCursor: "c1" }))
          .mockReturnValueOnce(new Promise<Response>(() => undefined)),
      );
      const { stories } = openPage();
      await vi.advanceTimersByTimeAsync(0);
      stories.loadMore();
      await vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS - 1);
      expect(stories.getSnapshot().moreStatus).toBe("loading");

      await vi.advanceTimersByTimeAsync(1);

      expect(stories.getSnapshot()).toMatchObject({
        load: { stories: [story] },
        moreStatus: "failed",
      });
    } finally {
      vi.useRealTimers();
    }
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
    it("waits for a refetch, then adds the page after the fresh list", async () => {
      const [old, fresh, next] = ["abc21", "abc22", "abc23"].map((id) =>
        Object.assign({}, story, { id }),
      );
      const fetchMock = vi.fn<typeof fetch>();
      const refetch = Promise.withResolvers<Response>();
      fetchMock
        .mockResolvedValueOnce(jsonResponse(200, { stories: [old], nextCursor: "old" }))
        .mockReturnValueOnce(refetch.promise)
        .mockResolvedValueOnce(jsonResponse(200, { stories: [next], nextCursor: null }));
      vi.stubGlobal("fetch", fetchMock);
      const { stories, returned } = openPage();
      await vi.waitFor(() => {
        expect(stories.getSnapshot().load.type).toBe("loaded");
      });
      returned.forEach((listener) => {
        listener();
      });

      stories.loadMore();
      expect(stories.getSnapshot().moreStatus).toBe("loading");
      await vi.waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(2);
      });
      refetch.resolve(jsonResponse(200, { stories: [fresh], nextCursor: "fresh" }));

      await vi.waitFor(() => {
        expect(stories.getSnapshot()).toEqual({
          load: { type: "loaded", stories: [fresh, next], nextCursor: null },
          moreStatus: "idle",
          refresh: "ok",
        });
      });
      expect(fetchMock).toHaveBeenLastCalledWith("/api/stories?cursor=fresh", expect.anything());
    });

    it("is brought by a refetch that starts while it is on its way", async () => {
      const [first, next] = ["abc21", "abc22"].map((id) => Object.assign({}, story, { id }));
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, { stories: [first], nextCursor: "c1" }))
        .mockReturnValueOnce(new Promise<Response>(() => undefined))
        .mockResolvedValueOnce(jsonResponse(200, { stories: [first], nextCursor: "c1" }))
        .mockResolvedValueOnce(jsonResponse(200, { stories: [next], nextCursor: null }));
      vi.stubGlobal("fetch", fetchMock);
      const { stories, returned } = openPage();
      await vi.waitFor(() => {
        expect(stories.getSnapshot().load.type).toBe("loaded");
      });
      stories.loadMore();
      await vi.waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(2);
      });

      returned.forEach((listener) => {
        listener();
      });
      expect(stories.getSnapshot().moreStatus).toBe("loading");

      await vi.waitFor(() => {
        expect(stories.getSnapshot()).toEqual({
          load: { type: "loaded", stories: [first, next], nextCursor: null },
          moreStatus: "idle",
          refresh: "ok",
        });
      });
    });

    it("fails when the refetch that was to bring it does", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, { stories: [story], nextCursor: "c1" }))
        .mockReturnValueOnce(new Promise<Response>(() => undefined))
        .mockResolvedValue(jsonResponse(500, { error: "internal_error" }));
      vi.stubGlobal("fetch", fetchMock);
      const { stories, returned } = openPage();
      await vi.waitFor(() => {
        expect(stories.getSnapshot().load.type).toBe("loaded");
      });
      stories.loadMore();
      await vi.waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(2);
      });

      returned.forEach((listener) => {
        listener();
      });

      await vi.waitFor(() => {
        expect(stories.getSnapshot()).toMatchObject({
          load: { stories: [story] },
          moreStatus: "failed",
        });
      });
    });

    it("has nothing to ask for when the refetch brings the whole list", async () => {
      const refetch = Promise.withResolvers<Response>();
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, { stories: [story], nextCursor: "c1" }))
        .mockReturnValueOnce(refetch.promise);
      vi.stubGlobal("fetch", fetchMock);
      const { stories, returned } = openPage();
      await vi.waitFor(() => {
        expect(stories.getSnapshot().load.type).toBe("loaded");
      });
      returned.forEach((listener) => {
        listener();
      });

      stories.loadMore();
      refetch.resolve(jsonResponse(200, { stories: [story], nextCursor: null }));

      await vi.waitFor(() => {
        expect(stories.getSnapshot()).toEqual({
          load: { type: "loaded", stories: [story], nextCursor: null },
          moreStatus: "idle",
          refresh: "ok",
        });
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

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
