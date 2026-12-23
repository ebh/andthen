import { afterEach, describe, expect, it, vi } from "vitest";

import type { ApiFailure, ApiResult } from "../api/api";
import { ME, OTHER, jsonResponse, storyView, userIdOf } from "../testing/testFixtures";
import { drafts } from "./drafts";
import { setSessionSource, type SessionSource } from "./sessionToken";
import { otherAuthorsIn, createStory, nextLoad, type StoryLoad } from "./story";
import { startStoryLive } from "./storyLive";

const live = vi.hoisted(() => ({
  setTurnEnd: vi.fn<(endsAt: number | null) => void>(),
  stop: vi.fn<() => void>(),
}));
// Opens a real WebSocket; its logic is covered in live.test.ts and storyLive.jsdom.test.ts.
vi.mock("./storyLive", () => ({ startStoryLive: vi.fn<typeof startStoryLive>(() => live) }));

/** The pages a test opened. One left open would hear the next test's session end. */
const openPages = new Set<() => void>();

afterEach(() => {
  for (const close of openPages) {
    close();
  }
  openPages.clear();
  vi.mocked(startStoryLive).mockClear();
  live.setTurnEnd.mockClear();
  live.stop.mockClear();
  vi.unstubAllGlobals();
});

const view = storyView({ participants: [ME, OTHER], holderId: OTHER, lastWriterId: ME });
const viewOthersWrote = storyView({
  participants: [ME, OTHER],
  holderId: ME,
  lastWriterId: OTHER,
});

function openPage() {
  const authorsSeen = vi.fn<(userIds: readonly string[]) => void>();
  const story = createStory("abc12", authorsSeen);
  const close = story.subscribe(() => undefined);
  openPages.add(close);

  return { story, authorsSeen, close };
}

describe("createStory", () => {
  it("starts loading, then holds the story", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(jsonResponse(200, view)));
    const { story } = openPage();
    expect(story.getSnapshot()).toEqual({ type: "loading" });

    await vi.waitFor(() => {
      expect(story.getSnapshot()).toEqual({ type: "loaded", view, refreshFailed: false });
    });
  });

  it("keeps the story on screen when a reload fails, and clears the flag when one succeeds", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, view))
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(jsonResponse(200, view));
    vi.stubGlobal("fetch", fetchMock);
    const { story } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });

    story.refetch();
    await vi.waitFor(() => {
      expect(story.getSnapshot()).toEqual({ type: "loaded", view, refreshFailed: true });
    });

    story.refetch();
    await vi.waitFor(() => {
      expect(story.getSnapshot()).toEqual({ type: "loaded", view, refreshFailed: false });
    });
  });

  it("drops the reply of a request that a newer one has overtaken", async () => {
    const replies: ((response: Response) => void)[] = [];
    vi.stubGlobal(
      "fetch",
      () =>
        new Promise<Response>((resolve) => {
          replies.push(resolve);
        }),
    );
    const { story } = openPage();
    await vi.waitFor(() => {
      expect(replies).toHaveLength(1);
    });
    story.refetch();
    await vi.waitFor(() => {
      expect(replies).toHaveLength(2);
    });

    replies[1]?.(jsonResponse(200, view));
    await Promise.resolve();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });
    replies[0]?.(jsonResponse(404, { error: "not_found" }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(story.getSnapshot().type).toBe("loaded");
  });

  it("drops the reply that arrives after the page is gone", async () => {
    const replies: ((response: Response) => void)[] = [];
    vi.stubGlobal(
      "fetch",
      () =>
        new Promise<Response>((resolve) => {
          replies.push(resolve);
        }),
    );
    const { story, close } = openPage();
    await vi.waitFor(() => {
      expect(replies).toHaveLength(1);
    });
    close();

    replies[0]?.(jsonResponse(200, view));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(story.getSnapshot()).toEqual({ type: "loading" });
  });

  // Pins a leave on another device, or one whose reply was lost, while this page is open.
  it("forgets the draft of the reader who left once a reload says so", async () => {
    const clear = vi.spyOn(drafts, "clear");
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, view))
        .mockResolvedValueOnce(
          jsonResponse(403, {
            error: "left_story",
            participantId: ME,
            displayName: "Me",
            opening: "Once upon a time.",
            openingAuthorId: userIdOf(ME),
          }),
        ),
    );
    const { story } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });
    expect(clear).not.toHaveBeenCalled();

    story.refetch();

    await vi.waitFor(() => {
      expect(clear).toHaveBeenCalledExactlyOnceWith(ME);
    });
    expect(story.getSnapshot().type).toBe("left");
    clear.mockRestore();
  });

  // Pins when the socket runs: only a participant may listen, so it opens once the story has
  // loaded, follows each new turn, and closes as soon as the page no longer shows the story.
  it("keeps the live connection open only while the story is loaded", async () => {
    const next = storyView({ participants: [ME, OTHER], holderId: null, lastWriterId: ME });
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(403, { error: "not_participant" }))
        .mockResolvedValueOnce(jsonResponse(200, view))
        .mockResolvedValueOnce(jsonResponse(200, next))
        .mockResolvedValueOnce(jsonResponse(404, { error: "not_found" }))
        .mockResolvedValueOnce(jsonResponse(200, view)),
    );
    const { story, close } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("not_joined");
    });
    expect(startStoryLive).not.toHaveBeenCalled();

    story.refetch();
    await vi.waitFor(() => {
      expect(startStoryLive).toHaveBeenCalledExactlyOnceWith(
        "abc12",
        view.turn.endsAt,
        story.refetch,
      );
    });

    story.refetch();
    await vi.waitFor(() => {
      expect(live.setTurnEnd).toHaveBeenCalledExactlyOnceWith(null);
    });
    expect(startStoryLive).toHaveBeenCalledOnce();
    expect(live.stop).not.toHaveBeenCalled();

    story.refetch();
    await vi.waitFor(() => {
      expect(live.stop).toHaveBeenCalledOnce();
    });

    story.refetch();
    await vi.waitFor(() => {
      expect(startStoryLive).toHaveBeenCalledTimes(2);
    });
    close();
    expect(live.stop).toHaveBeenCalledTimes(2);
  });

  // Pins that an action which finishes after the writer has left the page fetches nothing: its
  // reply would open a socket that nothing closes.
  it("does not fetch once the page has gone", () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, view));
    vi.stubGlobal("fetch", fetchMock);
    const { story, close } = openPage();
    close();
    fetchMock.mockClear();

    story.refetch();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  // Pins that a sign-out in another tab takes the account's story off the page at once: the list of
  // blocks then belongs to someone who has blocked nobody, so a blocked author's text would show.
  it("drops the story when the session ends, and loads it as whoever is left", async () => {
    const signedIn: SessionSource = {
      isLoaded: true,
      isSignedIn: true,
      getToken: () => Promise.resolve("jwt"),
    };
    setSessionSource(signedIn);
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, view))
      .mockResolvedValue(jsonResponse(403, { error: "not_participant" }));
    vi.stubGlobal("fetch", fetchMock);
    const { story, close } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });

    setSessionSource({ ...signedIn, isSignedIn: false });
    expect(story.getSnapshot()).toEqual({ type: "loading" });
    expect(live.stop).toHaveBeenCalledOnce();
    await vi.waitFor(() => {
      expect(story.getSnapshot()).toEqual({ type: "not_joined" });
    });

    close();
    setSessionSource(signedIn);
    setSessionSource(null);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  // Pins that a blocked author's passage can't show on the word of a list of blocks that
  // predates it: the authors are reported before the page can render them.
  it("reports the authors in a reply before the page shows it", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(jsonResponse(200, viewOthersWrote)));
    const { story, authorsSeen } = openPage();
    const shownWhenReported: string[] = [];
    authorsSeen.mockImplementation(() => {
      shownWhenReported.push(story.getSnapshot().type);
    });

    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });

    expect(authorsSeen).toHaveBeenCalledExactlyOnceWith([userIdOf(OTHER)]);
    expect(shownWhenReported).toEqual(["loading"]);
  });

  // Pins that a refetch between a sign-in and its merge leaves the dropped list of blocks alone. A
  // list fetched then lacks this device's blocks, so a blocked author's text would show.
  it("reports the authors again only when they change", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(jsonResponse(200, viewOthersWrote)));
    vi.stubGlobal("fetch", fetchMock);
    const { story, authorsSeen } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });
    const firstLoad = story.getSnapshot();

    story.refetch();
    await vi.waitFor(() => {
      expect(story.getSnapshot()).not.toBe(firstLoad);
    });

    expect(authorsSeen).toHaveBeenCalledOnce();
  });

  it("reports the authors again to a page that opens the story again", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(jsonResponse(200, viewOthersWrote)));
    const { story, authorsSeen, close } = openPage();
    await vi.waitFor(() => {
      expect(authorsSeen).toHaveBeenCalledOnce();
    });
    close();

    openPages.add(story.subscribe(() => undefined));

    await vi.waitFor(() => {
      expect(authorsSeen).toHaveBeenCalledTimes(2);
    });
  });
});

describe("otherAuthorsIn", () => {
  const left = {
    type: "left",
    participantId: "aaaaa",
    displayName: "Ana",
    opening: "Once.",
    openingIsMine: false,
  } as const;

  const viewWithBoth = { ...view, passages: [...view.passages, ...viewOthersWrote.passages] };

  it.each<[string, StoryLoad, string[]]>([
    [
      "every passage's author, the reader left out",
      { type: "loaded", view: viewWithBoth, refreshFailed: false },
      [userIdOf(OTHER)],
    ],
    [
      "nobody when the opening the reader left behind is their own",
      { ...left, openingAuthorId: "u1", openingIsMine: true },
      [],
    ],
    ["the opening's author of a story left behind", { ...left, openingAuthorId: "u1" }, ["u1"]],
    ["nobody when that author is unknown", { ...left, openingAuthorId: undefined }, []],
    ["nobody before the story has loaded", { type: "loading" }, []],
  ])("names %s", (_name, load, expected) => {
    expect(otherAuthorsIn(load)).toEqual(expected);
  });
});

function failed(failure: ApiFailure): ApiResult<typeof view> {
  return { ok: false, failure };
}

describe("nextLoad", () => {
  const loaded: StoryLoad = { type: "loaded", view, refreshFailed: false };
  const loading: StoryLoad = { type: "loading" };
  const left: ApiFailure = {
    type: "left_story",
    participantId: "aaaaa",
    displayName: "Ana",
    opening: "Once.",
    openingAuthorId: "u1",
    openingIsMine: false,
  };
  const leftToOlderWorker: ApiFailure = {
    type: "left_story",
    participantId: undefined,
    displayName: "Ana",
    opening: "Once.",
    openingAuthorId: undefined,
    openingIsMine: false,
  };
  const network: ApiFailure = { type: "network" };

  it.each<[string, StoryLoad, ApiResult<typeof view>, StoryLoad]>([
    ["a story", loading, { ok: true, value: view }, loaded],
    [
      "a story after a failed reload",
      { type: "loaded", view, refreshFailed: true },
      { ok: true, value: view },
      loaded,
    ],
    [
      "a story this browser hasn't joined",
      loading,
      failed({ type: "rejected", status: 403, code: "not_participant" }),
      { type: "not_joined" },
    ],
    [
      "a story that doesn't exist",
      loading,
      failed({ type: "rejected", status: 404, code: "not_found" }),
      { type: "not_found" },
    ],
    [
      "a writer who left, on a first load",
      loading,
      failed(left),
      {
        type: "left",
        participantId: "aaaaa",
        displayName: "Ana",
        opening: "Once.",
        openingAuthorId: "u1",
        openingIsMine: false,
      },
    ],
    [
      "a writer who left, from a Worker that names no opening author",
      loading,
      failed(leftToOlderWorker),
      {
        type: "left",
        participantId: undefined,
        displayName: "Ana",
        opening: "Once.",
        openingAuthorId: undefined,
        openingIsMine: false,
      },
    ],
    [
      "a writer who left, on a reload of a loaded story",
      loaded,
      failed(left),
      {
        type: "left",
        participantId: "aaaaa",
        displayName: "Ana",
        opening: "Once.",
        openingAuthorId: "u1",
        openingIsMine: false,
      },
    ],
    [
      "any other failure of a reload, keeping the story",
      loaded,
      failed(network),
      { type: "loaded", view, refreshFailed: true },
    ],
    [
      "any other failure of a first load",
      loading,
      failed(network),
      { type: "failed", failure: network },
    ],
  ])("moves on from %s", (_name, previous, result, expected) => {
    expect(nextLoad(previous, result)).toEqual(expected);
  });
});
