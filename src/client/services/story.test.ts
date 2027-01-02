import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StorySummary } from "../../shared/api";
import type { ApiFailure, ApiResult } from "../api/api";
import { ME, OTHER, jsonResponse, storyView, userIdOf } from "../testing/testFixtures";
import { tellPassageAdded } from "./addedPassages";
import { drafts } from "./drafts";
import { keptStories } from "./myStories";
import { keptName } from "./ownName";
import { STORY_WAIT_LIMIT_MS } from "./requestLimit";
import { setSessionSource, type SessionSource } from "./sessionToken";
import { otherAuthorsIn, createStory, nextLoad, type StoryLoad } from "./story";
import { startStoryLive } from "./storyLive";
import { tellUserChanged } from "./userChanged";

const live = vi.hoisted(() => ({
  setTurnEnd: vi.fn<(endsAt: number | null) => void>(),
  stop: vi.fn<() => void>(),
}));
// Opens a real WebSocket; its logic is covered in live.test.ts and storyLive.jsdom.test.ts.
vi.mock("./storyLive", () => ({ startStoryLive: vi.fn<typeof startStoryLive>(() => live) }));

// Listens to the browser, which a Node test has none of. loadRetry.jsdom.test.ts covers it.
// The page is hidden unless a test is about loading again by itself, which would race with the rest.
const app = vi.hoisted(() => ({ hidden: true }));
vi.mock("../platform/platformRetryChance", () => ({
  isAppHidden: () => app.hidden,
  onRetryChance: () => () => undefined,
}));

const SIGNED_IN: SessionSource = {
  isLoaded: true,
  isSignedIn: true,
  getToken: () => Promise.resolve("jwt"),
};

/** The pages a test opened. One left open would hear the next test's session end. */
const openPages = new Set<() => void>();

afterEach(() => {
  app.hidden = true;
  for (const close of openPages) {
    close();
  }
  openPages.clear();
  setSessionSource(null);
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

function afterMs(ms: number, reply: () => Response): Promise<Response> {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(reply());
    }, ms);
  });
}

function openPage() {
  const authorsSeen = vi.fn<(userIds: readonly string[]) => void>();
  const story = createStory("abc12", authorsSeen);
  const close = story.subscribe(() => undefined);
  openPages.add(close);

  return { story, authorsSeen, close };
}

function textsIn(load: StoryLoad): string[] {
  return load.type === "loaded" ? load.view.passages.map(({ text }) => text) : [];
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

  // A handover makes the app somebody else while the story can be open under it.
  it("loads the story again for who this device has become, with the words that came along", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(jsonResponse(200, view)));
    const { story, close } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });

    const takeForStory = vi.spyOn(drafts, "takeForStory").mockClear();
    tellUserChanged();

    expect(story.getSnapshot()).toEqual({ type: "loading" });
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });
    expect(takeForStory).toHaveBeenCalledExactlyOnceWith("abc12", view.me);
    close();
    tellUserChanged();
    expect(story.getSnapshot().type).toBe("loaded");
  });

  describe("with the home page's list kept", () => {
    const listed: StorySummary = {
      id: "abc12",
      opening: "Once upon a time.",
      openingAuthorId: userIdOf(ME),
      openingIsMine: true,
      holderName: "Me",
      isMyTurn: true,
      endsAt: 1,
      writerCount: 2,
    };
    const other = { ...listed, id: "xyz89" };

    const listAfter = async (response: Response, type: StoryLoad["type"]) => {
      keptStories.keep({ type: "loaded", stories: [listed, other], nextCursor: "c1" });
      vi.stubGlobal("fetch", () => Promise.resolve(response));
      const { story } = openPage();
      expect(keptStories.get()?.stories).toEqual([listed, other]);
      await vi.waitFor(() => {
        expect(story.getSnapshot().type).toBe(type);
      });

      return keptStories.get();
    };

    it("tells the list whose turn it now is", async () => {
      const kept = await listAfter(jsonResponse(200, view), "loaded");

      expect(kept?.nextCursor).toBe("c1");
      expect(kept?.stories.map(({ id, isMyTurn }) => [id, isMyTurn])).toEqual([
        ["xyz89", true],
        ["abc12", false],
      ]);
    });

    it("keeps the name its writer has just given, so the home page does not ask for it again", async () => {
      keptName.keep({ type: "loaded", displayName: null });

      await listAfter(jsonResponse(200, view), "loaded");

      expect(keptName.get()).toEqual({
        type: "loaded",
        displayName: view.participants.find(({ id }) => id === view.me)?.displayName,
      });
    });

    it("takes a story that has gone off the list", async () => {
      const kept = await listAfter(jsonResponse(404, { error: "not_found" }), "not_found");

      expect(kept?.stories).toEqual([other]);
    });

    it("leaves the list alone when the story can't be loaded", async () => {
      const kept = await listAfter(jsonResponse(500, { error: "internal_error" }), "failed");

      expect(kept?.stories).toEqual([listed, other]);
    });
  });

  it("starts no list of its own", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(jsonResponse(200, view)));
    const { story } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });

    expect(keptStories.get()).toBeNull();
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

  // Pins that a server which takes the request and never answers does not leave the page opening for ever.
  it("gives up on a load that is not answered in time", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", () => new Promise(() => undefined));
    const { story } = openPage();

    await vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS - 1);
    expect(story.getSnapshot()).toEqual({ type: "loading" });
    await vi.advanceTimersByTimeAsync(1);

    expect(story.getSnapshot()).toEqual({
      type: "failed",
      failure: { type: "network" },
      unanswered: true,
    });
    vi.useRealTimers();
  });

  describe("with a server that always takes longer than the limit", () => {
    const SLOW_MS = STORY_WAIT_LIMIT_MS + 5000;

    beforeEach(() => {
      app.hidden = false;
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    // Pins that the retries do not throw away the answer that is on its way, so the page never opens.
    it.each([
      { answer: "the story", reply: () => jsonResponse(200, view), shows: "loaded" },
      {
        answer: "a refusal",
        reply: () => jsonResponse(403, { error: "not_participant" }),
        shows: "not_joined",
      },
    ])("shows $answer when it comes, and stops trying", async ({ reply, shows }) => {
      const fetchMock = vi.fn<typeof fetch>(() => afterMs(SLOW_MS, reply));
      vi.stubGlobal("fetch", fetchMock);
      const { story } = openPage();

      await vi.advanceTimersByTimeAsync(SLOW_MS);

      expect(story.getSnapshot().type).toBe(shows);
      const calls = fetchMock.mock.calls.length;
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(story.getSnapshot().type).toBe(shows);
      expect(fetchMock).toHaveBeenCalledTimes(calls);
    });

    // Pins that the turn's timer, which goes on until the turn has changed, lets the story load.
    it("sends one load at a time when a turn has ended, and shows its answer", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, view))
        .mockImplementation(() => afterMs(6000, () => jsonResponse(200, viewOthersWrote)));
      vi.stubGlobal("fetch", fetchMock);
      const { story } = openPage();
      await vi.advanceTimersByTimeAsync(0);
      const listener = vi.mocked(startStoryLive).mock.lastCall?.[2];

      listener?.turnEnded();
      await vi.advanceTimersByTimeAsync(5000);
      listener?.turnEnded();
      await vi.advanceTimersByTimeAsync(1000);

      expect(story.getSnapshot()).toMatchObject({ view: viewOthersWrote });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      listener?.turnEnded();
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("drops the answer once a later try has been answered", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockImplementationOnce(() => afterMs(SLOW_MS, () => jsonResponse(200, view)))
        .mockResolvedValueOnce(jsonResponse(200, viewOthersWrote));
      vi.stubGlobal("fetch", fetchMock);
      const { story } = openPage();

      await vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS + 1000);
      expect(story.getSnapshot()).toMatchObject({ view: viewOthersWrote });
      await vi.advanceTimersByTimeAsync(SLOW_MS);

      expect(story.getSnapshot()).toMatchObject({ view: viewOthersWrote });
    });

    it("drops an answer from before the page asked for the story again", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, viewOthersWrote))
        .mockImplementationOnce(() => afterMs(SLOW_MS, () => jsonResponse(200, view)))
        .mockImplementation(() => new Promise(() => undefined));
      vi.stubGlobal("fetch", fetchMock);
      const { story } = openPage();
      await vi.advanceTimersByTimeAsync(0);
      story.refetch();
      await vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS);

      story.refetch();
      await vi.advanceTimersByTimeAsync(SLOW_MS);

      expect(story.getSnapshot()).toMatchObject({ view: viewOthersWrote });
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

  // Pins that a passage the server has accepted never leaves the page again: the load that follows may fail.
  it("shows an added passage at once, and keeps it when the story can't be reloaded", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, viewOthersWrote))
      .mockRejectedValue(new TypeError("offline"));
    vi.stubGlobal("fetch", fetchMock);
    const { story, close } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });
    const added = {
      storyId: "abc12",
      participantId: ME,
      turnVersion: viewOthersWrote.turn.version,
      passageId: "c2",
      text: "The gate creaked",
      startsParagraph: false,
    };

    tellPassageAdded({ ...added, storyId: "def34" });
    expect(textsIn(story.getSnapshot())).not.toContain("The gate creaked");
    tellPassageAdded(added);
    expect(textsIn(story.getSnapshot())).toContain("The gate creaked");
    expect(story.getSnapshot()).toMatchObject({ view: { turn: { holderId: OTHER } } });

    story.refetch();
    await vi.waitFor(() => {
      expect(story.getSnapshot()).toMatchObject({ refreshFailed: true });
    });
    expect(textsIn(story.getSnapshot())).toContain("The gate creaked");

    close();
    const last = story.getSnapshot();
    tellPassageAdded({ ...added, passageId: "c3", participantId: OTHER });
    expect(story.getSnapshot()).toBe(last);
  });

  // Pins that a story opened without a signal opens by itself once there is one.
  it("opens by itself after a load that failed, and stops trying once it has", async () => {
    app.hidden = false;
    vi.useFakeTimers();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValue(jsonResponse(200, view));
    vi.stubGlobal("fetch", fetchMock);
    const { story } = openPage();
    await vi.advanceTimersByTimeAsync(0);
    expect(story.getSnapshot().type).toBe("failed");

    await vi.advanceTimersByTimeAsync(60_000);

    expect(story.getSnapshot().type).toBe("loaded");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it("clears a failed reload by itself", async () => {
    app.hidden = false;
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, view))
        .mockRejectedValueOnce(new TypeError("offline"))
        .mockResolvedValueOnce(jsonResponse(200, view)),
    );
    const { story } = openPage();
    await vi.advanceTimersByTimeAsync(0);
    story.refetch();
    await vi.advanceTimersByTimeAsync(0);
    expect(story.getSnapshot()).toMatchObject({ refreshFailed: true });

    await vi.advanceTimersByTimeAsync(1000);

    expect(story.getSnapshot()).toMatchObject({ type: "loaded", refreshFailed: false });
    vi.useRealTimers();
  });

  it("stops trying once the page is gone", async () => {
    app.hidden = false;
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline"));
    vi.stubGlobal("fetch", fetchMock);
    const { close } = openPage();
    await vi.advanceTimersByTimeAsync(0);

    close();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(fetchMock).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  describe("when the reader tries again", () => {
    const TRYING = { type: "failed", retrying: true };

    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("says that it is trying, and asks once however often they press", async () => {
      const second = Promise.withResolvers<Response>();
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockRejectedValueOnce(new TypeError("offline"))
        .mockReturnValue(second.promise);
      vi.stubGlobal("fetch", fetchMock);
      const { story } = openPage();
      await vi.advanceTimersByTimeAsync(0);

      story.tryAgain();
      story.tryAgain();
      await vi.advanceTimersByTimeAsync(0);

      expect(story.getSnapshot()).toMatchObject(TRYING);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      second.resolve(jsonResponse(500, { error: "internal_error" }));
      await vi.advanceTimersByTimeAsync(0);
      expect(story.getSnapshot()).toEqual({
        type: "failed",
        failure: { type: "rejected", status: 500, code: "internal_error" },
      });
    });

    it("does nothing to a story that is open", async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, view));
      vi.stubGlobal("fetch", fetchMock);
      const { story } = openPage();
      await vi.advanceTimersByTimeAsync(0);

      story.tryAgain();
      await vi.advanceTimersByTimeAsync(0);

      expect(story.getSnapshot().type).toBe("loaded");
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    // Pins that a press does not throw away the answer that is on its way.
    it("still opens on the answer to the load before", async () => {
      vi.stubGlobal("fetch", () => afterMs(20_000, () => jsonResponse(200, view)));
      const { story } = openPage();
      await vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS + 1000);

      story.tryAgain();
      await vi.advanceTimersByTimeAsync(3999);
      expect(story.getSnapshot()).toMatchObject(TRYING);
      await vi.advanceTimersByTimeAsync(1);

      expect(story.getSnapshot().type).toBe("loaded");
    });

    // Pins that the error does not come back while the try the reader asked for is still waiting.
    it("keeps trying when the load before it runs out of time", async () => {
      app.hidden = false;
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockRejectedValueOnce(new TypeError("offline"))
        .mockImplementation(() => new Promise(() => undefined));
      vi.stubGlobal("fetch", fetchMock);
      const { story } = openPage();
      // The page tries by itself first.
      await vi.advanceTimersByTimeAsync(500);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(9500);

      story.tryAgain();
      await vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS - 1);
      expect(story.getSnapshot()).toMatchObject(TRYING);
      await vi.advanceTimersByTimeAsync(1);

      expect(story.getSnapshot()).toEqual({
        type: "failed",
        failure: { type: "network" },
        unanswered: true,
      });
    });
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

  // Pins that a suspension, which the writer did not choose, keeps what they had written.
  it("keeps the draft of a reader a suspension took out", async () => {
    const clear = vi.spyOn(drafts, "clear");
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValueOnce(
        jsonResponse(403, {
          error: "left_story",
          participantId: ME,
          displayName: "Me",
          opening: "Once upon a time.",
          openingAuthorId: userIdOf(ME),
          suspended: true,
        }),
      ),
    );
    const { story } = openPage();

    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("left");
    });
    expect(clear).not.toHaveBeenCalled();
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
        expect.objectContaining({ refetch: story.refetch }),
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
  // blocks then belongs to someone who has blocked nobody, so a blocked author's text would show. The
  // writer is told they are signed out: the join form would make them a second person in the story.
  it("drops the story when the session ends, and says so to a writer nobody knows now", async () => {
    const signedIn = SIGNED_IN;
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
      expect(story.getSnapshot()).toEqual({ type: "signed_out", participantId: ME });
    });

    close();
    setSessionSource(signedIn);
    setSessionSource(null);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  // Pins the way back in: the iOS app keeps this page under the sign-in page, so it must load the story
  // by itself once someone has signed in.
  it.each([
    { was: "signed out", first: jsonResponse(401, { error: "invalid_session_token" }) },
    { was: "not joined", first: jsonResponse(403, { error: "not_participant" }) },
  ])("loads the story again when someone signs in to a page that is $was", async ({ first }) => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValueOnce(first).mockResolvedValue(jsonResponse(200, view)),
    );
    const { story } = openPage();
    await vi.waitFor(() => {
      expect(["signed_out", "not_joined"]).toContain(story.getSnapshot().type);
    });

    setSessionSource(SIGNED_IN);

    expect(story.getSnapshot()).toEqual({ type: "loading" });
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });
  });

  // Pins that a slow Clerk does not ask a writer who is in the story to join it: the first request goes
  // out for nobody, and its answer comes after their session has appeared.
  it("asks again when the session appears while the first load is on its way", async () => {
    const first = Promise.withResolvers<Response>();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(jsonResponse(200, view));
    vi.stubGlobal("fetch", fetchMock);
    const { story } = openPage();
    const shown: string[] = [];
    openPages.add(
      story.subscribe(() => {
        shown.push(story.getSnapshot().type);
      }),
    );
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    setSessionSource(SIGNED_IN);
    first.resolve(jsonResponse(403, { error: "not_participant" }));

    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });
    expect(shown).not.toContain("not_joined");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("fetches once when Clerk loads before the first request goes out", async () => {
    setSessionSource(null);
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, view));
    vi.stubGlobal("fetch", fetchMock);
    const { story } = openPage();

    setSessionSource(SIGNED_IN);

    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("leaves a story that is open alone when someone signs in", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, view));
    vi.stubGlobal("fetch", fetchMock);
    const { story } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });

    setSessionSource(SIGNED_IN);

    expect(story.getSnapshot().type).toBe("loaded");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("shows the answer to a reload that was out when someone signed in", async () => {
    const reload = Promise.withResolvers<Response>();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, view))
      .mockReturnValueOnce(reload.promise);
    vi.stubGlobal("fetch", fetchMock);
    const { story } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });
    story.refetch();
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    setSessionSource(SIGNED_IN);
    reload.resolve(jsonResponse(200, viewOthersWrote));

    await vi.waitFor(() => {
      expect(story.getSnapshot()).toMatchObject({ view: viewOthersWrote });
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  // Pins that a refusal of the reader who has gone is not shown to the one who has signed in.
  it("asks again when a reload is refused after someone else has signed in", async () => {
    const reload = Promise.withResolvers<Response>();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, view))
      .mockReturnValueOnce(reload.promise)
      .mockResolvedValue(jsonResponse(200, viewOthersWrote));
    vi.stubGlobal("fetch", fetchMock);
    const { story } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });
    story.refetch();
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    setSessionSource(SIGNED_IN);
    reload.resolve(jsonResponse(403, { error: "not_participant" }));

    await vi.waitFor(() => {
      expect(story.getSnapshot()).toMatchObject({ type: "loaded", view: viewOthersWrote });
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not come back to life when someone signs in after the page has gone", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(403, { error: "not_participant" }));
    vi.stubGlobal("fetch", fetchMock);
    const { story, close } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("not_joined");
    });

    close();
    setSessionSource(SIGNED_IN);

    expect(story.getSnapshot().type).toBe("not_joined");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  // Pins that a failed load in between does not turn the writer into a new person, and that signing in
  // does: an account that is not in the story may join it.
  it("remembers that the session ended until someone signs in again", async () => {
    setSessionSource(SIGNED_IN);
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, view))
        .mockRejectedValueOnce(new TypeError("offline"))
        .mockImplementation(() => Promise.resolve(jsonResponse(403, { error: "not_participant" }))),
    );
    const { story } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });
    setSessionSource({ ...SIGNED_IN, isSignedIn: false });
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("failed");
    });

    story.refetch();
    await vi.waitFor(() => {
      expect(story.getSnapshot()).toEqual({ type: "signed_out", participantId: ME });
    });

    setSessionSource(SIGNED_IN);
    await vi.waitFor(() => {
      expect(story.getSnapshot()).toEqual({ type: "not_joined", story: null });
    });
  });

  it("still asks someone who had not joined to join after their session ends", async () => {
    setSessionSource(SIGNED_IN);
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(jsonResponse(403, { error: "not_participant" })));
    vi.stubGlobal("fetch", fetchMock);
    const { story } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot()).toEqual({ type: "not_joined", story: null });
    });

    setSessionSource({ ...SIGNED_IN, isSignedIn: false });

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(story.getSnapshot()).toEqual({ type: "not_joined", story: null });
    });
  });

  // Pins that nothing of an account stays for the home page once the server has refused its session.
  it("drops the list and the name kept for the home page when a session is refused", async () => {
    setSessionSource(SIGNED_IN);
    keptStories.keep({ type: "loaded", stories: [], nextCursor: null });
    keptName.keep({ type: "loaded", displayName: "Ana" });
    vi.stubGlobal("fetch", () =>
      Promise.resolve(jsonResponse(401, { error: "invalid_session_token" })),
    );

    const { story } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("signed_out");
    });

    expect(keptStories.get()).toBeNull();
    expect(keptName.get()).toBeNull();
  });

  it("drops a load on its way when a session the server refused then ends", async () => {
    setSessionSource(SIGNED_IN);
    const late = Promise.withResolvers<Response>();
    let isSlow = false;
    const fetchMock = vi.fn<typeof fetch>(() =>
      isSlow
        ? late.promise
        : Promise.resolve(jsonResponse(401, { error: "invalid_session_token" })),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { story } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("signed_out");
    });
    isSlow = true;
    const sent = fetchMock.mock.calls.length;
    story.refetch();
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.length).toBeGreaterThan(sent);
    });

    setSessionSource({ ...SIGNED_IN, isSignedIn: false });
    late.resolve(jsonResponse(200, view));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(story.getSnapshot().type).toBe("signed_out");
    expect(keptName.get()).toBeNull();
  });

  // Pins that ending a refused session, which the sign-in button does, leaves the page as it is.
  it("stays signed out when a session the server refused then ends", async () => {
    setSessionSource(SIGNED_IN);
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, view))
      .mockImplementation(() =>
        Promise.resolve(jsonResponse(401, { error: "invalid_session_token" })),
      );
    vi.stubGlobal("fetch", fetchMock);
    const { story } = openPage();
    await vi.waitFor(() => {
      expect(story.getSnapshot().type).toBe("loaded");
    });
    story.refetch();
    await vi.waitFor(() => {
      expect(story.getSnapshot()).toEqual({ type: "signed_out", participantId: ME });
    });
    const calls = fetchMock.mock.calls.length;

    setSessionSource({ ...SIGNED_IN, isSignedIn: false });

    expect(story.getSnapshot()).toEqual({ type: "signed_out", participantId: ME });
    expect(fetchMock).toHaveBeenCalledTimes(calls);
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
    refreshFailed: false,
    participantId: "aaaaa",
    displayName: "Ana",
    opening: "Once.",
    openingIsMine: false,
    needsCopyrightTerms: false,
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
      { ...left, openingAuthorId: "u1", openingIsMine: true, needsCopyrightTerms: false },
      [],
    ],
    ["the opening's author of a story left behind", { ...left, openingAuthorId: "u1" }, ["u1"]],
    ["nobody when that author is unknown", { ...left, openingAuthorId: undefined }, []],
    [
      "the opening's author of a story not joined yet",
      {
        type: "not_joined",
        story: { opening: "Once.", openingAuthorId: "u1", writerNames: ["Ana"] },
      },
      ["u1"],
    ],
    ["nobody when an older Worker says nothing of it", { type: "not_joined", story: null }, []],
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
    needsCopyrightTerms: false,
  };
  const leftToOlderWorker: ApiFailure = {
    type: "left_story",
    participantId: undefined,
    displayName: "Ana",
    opening: "Once.",
    openingAuthorId: undefined,
    openingIsMine: false,
    needsCopyrightTerms: false,
  };
  const openingAndWriters = { opening: "Once.", openingAuthorId: "u1", writerNames: ["Ana"] };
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
      { type: "not_joined", story: null },
    ],
    [
      "a story this browser hasn't joined, with what may be seen of it",
      loading,
      failed({ type: "not_participant", ...openingAndWriters }),
      { type: "not_joined", story: openingAndWriters },
    ],
    // Pins that a rejoin waiting on the terms page is not swapped for the failed screen, and that the
    // page can say the story did not load.
    [
      "a writer who left, on a reload with no connection",
      { ...left, type: "left", refreshFailed: false },
      failed(network),
      { ...left, type: "left", refreshFailed: true, retrying: false },
    ],
    [
      "a writer who left, on a retried reload the server fails",
      { ...left, type: "left", refreshFailed: true, retrying: true },
      failed({ type: "rejected", status: 503, code: "internal_error" }),
      { ...left, type: "left", refreshFailed: true, retrying: false },
    ],
    [
      "a session the server refuses, on a first load",
      loading,
      failed({ type: "rejected", status: 401, code: "invalid_session_token" }),
      { type: "signed_out", participantId: null },
    ],
    [
      "a session the server refuses, on a reload of a loaded story",
      loaded,
      failed({ type: "rejected", status: 401, code: "invalid_session_token" }),
      { type: "signed_out", participantId: ME },
    ],
    [
      "a session the server refuses, for a writer who had left",
      { ...left, type: "left", refreshFailed: false },
      failed({ type: "rejected", status: 401, code: "invalid_session_token" }),
      { type: "signed_out", participantId: "aaaaa" },
    ],
    [
      "a session the server refuses, for a writer an older Worker did not name",
      { ...leftToOlderWorker, type: "left", refreshFailed: false },
      failed({ type: "rejected", status: 401, code: "invalid_session_token" }),
      { type: "signed_out", participantId: null },
    ],
    [
      "a session the server refuses, on a page that says so already",
      { type: "signed_out", participantId: ME },
      failed({ type: "rejected", status: 401, code: "invalid_session_token" }),
      { type: "signed_out", participantId: ME },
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
        needsCopyrightTerms: false,
        refreshFailed: false,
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
        needsCopyrightTerms: false,
        refreshFailed: false,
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
        needsCopyrightTerms: false,
        refreshFailed: false,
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
