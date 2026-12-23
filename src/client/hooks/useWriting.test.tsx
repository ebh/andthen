import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PassageView, StoryView } from "../../shared/api";
import { announcement } from "../platform/platformAnnounce";
import { drafts } from "../services/drafts";
import { setSessionSource } from "../services/sessionToken";
import { ME, OTHER, THIRD, jsonResponse, storyView, userIdOf } from "../testing/testFixtures";
import { useWriting } from "./useWriting";

const reach = vi.hoisted(() => vi.fn<(storyId: string, passageId: string) => void>());
vi.mock("../services/lastReadPassage", () => ({ lastReadPassage: { reach } }));

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  reach.mockClear();
});

const writers = [ME, OTHER, THIRD];
const myTurn = storyView({ participants: writers, holderId: ME, lastWriterId: OTHER });
const theirTurn = storyView({
  participants: writers,
  holderId: OTHER,
  lastWriterId: THIRD,
  version: 4,
});

function withPassage(view: StoryView, passage: Partial<PassageView>): StoryView {
  const added = {
    id: "c2",
    authorId: userIdOf(ME),
    authorName: "Me",
    text: "The gate creaked",
    startsParagraph: false,
    createdAt: 2,
    ...passage,
  };

  return { ...view, passages: [...view.passages, added] };
}

describe("useWriting", () => {
  it("offers to start on the writer's own turn, and is ready once there is a passage", () => {
    const { writing } = setUp(myTurn);
    expect(writing()).toMatchObject({ composing: true, idle: true, ready: false, turnLost: null });

    act(() => {
      writing().edit("The gate creaked");
    });

    expect(writing()).toMatchObject({ idle: false, ready: true, length: 16 });
  });

  it("offers nothing to a writer whose turn it is not and who has written nothing", () => {
    const { writing } = setUp(theirTurn);

    expect(writing()).toMatchObject({ composing: false, idle: false, ready: false });
    expect(writing().turnLost).toBeNull();
  });

  it.each([
    { endsIn: 0, line: "Your time ran out." },
    { endsIn: 3_600_000, line: "Your turn passed." },
  ])("says why the turn went mid-draft: $line", ({ endsIn, line }) => {
    const now = Date.now();
    const holding = { ...myTurn, turn: { ...myTurn.turn, holderId: ME, endsAt: now + endsIn } };
    const { writing, show } = setUp(holding, now);
    act(() => {
      writing().edit("The gate creaked");
    });

    show(theirTurn);

    expect(writing().turnLost).toBe(`${line} Your text is kept for your next turn.`);
    expect(writing()).toMatchObject({ draft: "The gate creaked", composing: true, ready: false });
  });

  // Pins that the reason outlives a second change of turn, and goes when the turn comes back.
  it("keeps the lost-turn line while others take turns, and drops it on the writer's next one", () => {
    const now = Date.now();
    const holding = { ...myTurn, turn: { ...myTurn.turn, holderId: ME, endsAt: now } };
    const { writing, show } = setUp(holding, now);
    act(() => {
      writing().edit("The gate creaked");
    });
    show(theirTurn);
    show({ ...theirTurn, turn: { ...theirTurn.turn, version: 5 } });
    expect(writing().turnLost).toContain("Your time ran out.");

    show(myTurn);

    expect(writing().turnLost).toBeNull();
    expect(writing().draft).toBe("The gate creaked");
  });

  it("tells a writer who opens the page with a kept draft that the turn passed", () => {
    drafts.save(ME, { text: "Kept words", startsParagraph: true, sentAfter: null });

    const { writing } = setUp(theirTurn);

    expect(writing()).toMatchObject({
      draft: "Kept words",
      startsParagraph: true,
      turnLost: "Your turn passed. Your text is kept for your next turn.",
    });
  });

  it("keeps a focused field on the page after the lost draft is emptied", () => {
    const { writing, show } = setUp(myTurn);
    act(() => {
      writing().setFocused(true);
      writing().edit("The gate creaked");
    });
    show(theirTurn);

    act(() => {
      writing().edit("");
    });

    expect(writing().composing).toBe(true);
  });

  // Pins drafts per writer: two people on one device never see each other's words.
  it("keeps each writer's draft apart, with its paragraph choice", () => {
    const mine = setUp(myTurn);
    act(() => {
      mine.writing().edit("Mine alone");
    });
    act(() => {
      mine.writing().setStartsParagraph(true);
    });
    mine.unmount();

    const theirs = setUp({ ...myTurn, me: OTHER });
    expect(theirs.writing().draft).toBe("");
    theirs.unmount();

    expect(setUp(myTurn).writing()).toMatchObject({ draft: "Mine alone", startsParagraph: true });
  });

  it("puts a suggestion in place of the words, and brings them back", () => {
    const { writing } = setUp(myTurn);
    act(() => {
      writing().edit("My own words");
    });
    act(() => {
      writing().pick("A suggestion.");
    });
    expect(writing()).toMatchObject({
      draft: "A suggestion.",
      hasReplacedDraft: true,
      suggestionUnchanged: true,
    });
    act(() => {
      writing().edit("A suggestion. And more");
    });
    expect(writing().suggestionUnchanged).toBe(false);

    act(() => {
      writing().restore();
    });

    expect(writing()).toMatchObject({ draft: "My own words", hasReplacedDraft: false });
  });

  it("announces the limit being passed", () => {
    const { writing } = setUp(myTurn);

    act(() => {
      writing().edit("x".repeat(281));
    });

    expect(announcement.getSnapshot()).toBe("Over the limit by 1.");
  });

  it.each([
    { name: "an empty passage", view: myTurn, text: "   " },
    { name: "a passage past the limit", view: myTurn, text: "x".repeat(283) },
    { name: "someone else's turn", view: theirTurn, text: "The gate creaked" },
  ])("sends nothing for $name", ({ view, text }) => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const { writing } = setUp(view);
    act(() => {
      writing().edit(text);
    });

    act(() => {
      writing().send();
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(writing().sending).toBe(false);
  });

  it("says how far over a passage is when asked to send it", () => {
    const { writing } = setUp(myTurn);
    act(() => {
      writing().edit("x".repeat(283));
    });

    act(() => {
      writing().send();
    });

    expect(announcement.getSnapshot()).toBe("Too long to add. 3 characters over.");
  });

  it("sends once, holds the words still meanwhile, and clears them when the story has them", async () => {
    const reply = Promise.withResolvers<Response>();
    const fetchMock = vi.fn<typeof fetch>().mockReturnValueOnce(reply.promise);
    vi.stubGlobal("fetch", fetchMock);
    const { writing, show, refetch } = setUp(myTurn);
    act(() => {
      writing().edit("The gate creaked");
    });
    act(() => {
      writing().send();
    });
    act(() => {
      writing().send();
      writing().edit("Something else");
    });
    expect(writing()).toMatchObject({ sending: true, draft: "The gate creaked" });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    reply.resolve(jsonResponse(201, { passageId: "c2" }));
    await waitFor(() => {
      expect(refetch).toHaveBeenCalledOnce();
    });
    expect(reach).toHaveBeenCalledExactlyOnceWith("abc12", "c2");
    expect(drafts.read(ME).text).toBe("");
    expect(writing().draft).toBe("The gate creaked");

    show(withPassage(theirTurn, {}));

    expect(writing()).toMatchObject({ draft: "", sending: false, composing: false, error: null });

    // The same words on a later turn are a new passage, not the one already added.
    show(withPassage(myTurn, {}));
    act(() => {
      writing().edit("The gate creaked");
    });
    expect(writing().draft).toBe("The gate creaked");
  });

  // Pins that nothing pressed before the story shows a passage just sent comes back as a draft of the next one.
  it.each<{ press: string; act: (writing: ReturnType<typeof useWriting>) => void }>([
    {
      press: "a suggestion",
      act: (writing) => {
        writing.pick("Another suggestion.");
      },
    },
    {
      press: "'Bring back your words'",
      act: (writing) => {
        writing.restore();
      },
    },
    {
      press: "'New paragraph'",
      act: (writing) => {
        writing.setStartsParagraph(true);
      },
    },
  ])("keeps no draft of $press pressed while sending", async (pressed) => {
    const reply = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", () => reply.promise);
    const { writing, show, refetch } = setUp(myTurn);
    act(() => {
      writing().edit("My own words");
    });
    act(() => {
      writing().pick("A suggestion.");
    });
    act(() => {
      writing().send();
    });

    reply.resolve(jsonResponse(201, { passageId: "c2" }));
    await waitFor(() => {
      expect(refetch).toHaveBeenCalledOnce();
    });
    act(() => {
      pressed.act(writing());
    });
    expect(writing()).toMatchObject({ draft: "A suggestion.", suggestionUnchanged: true });
    show(withPassage(theirTurn, { text: "A suggestion." }));

    expect(writing()).toMatchObject({ draft: "", composing: false });
    expect(drafts.read(ME).text).toBe("");
  });

  // Pins that a slow reply does not throw away what the writer typed after they came back to the page.
  it("keeps words typed on a reopened page when the reply to the first page's send arrives", async () => {
    const reply = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", () => reply.promise);
    const first = setUp(myTurn);
    act(() => {
      first.writing().edit("The gate creaked");
    });
    act(() => {
      first.writing().send();
    });
    first.unmount();
    const { writing } = setUp(myTurn);
    act(() => {
      writing().edit("The gate creaked open");
    });

    reply.resolve(jsonResponse(201, { passageId: "c2" }));
    await waitFor(() => {
      expect(first.refetch).toHaveBeenCalledOnce();
    });

    expect(drafts.read(ME).text).toBe("The gate creaked open");
    expect(writing().draft).toBe("The gate creaked open");
  });

  // Pins that a reply which outlives the session does not move the next person's place in the story.
  it("does not mark the story read when the session has changed since the send", async () => {
    const reply = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", () => reply.promise);
    const { writing, refetch } = setUp(myTurn);
    act(() => {
      writing().edit("The gate creaked");
    });
    act(() => {
      writing().send();
    });

    setSessionSource({ isLoaded: true, isSignedIn: true, getToken: () => Promise.resolve("t") });
    reply.resolve(jsonResponse(201, { passageId: "c2" }));
    await waitFor(() => {
      expect(refetch).toHaveBeenCalledOnce();
    });
    setSessionSource(null);

    expect(reach).not.toHaveBeenCalled();
  });

  // Pins that a story that cannot be reloaded does not leave the field stuck on "sending".
  it("clears the words once sent when the story cannot be reloaded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse(201, { passageId: "c2" })),
    );
    const { writing, refreshFails } = setUp(myTurn);
    act(() => {
      writing().edit("The gate creaked");
      writing().setFocused(true);
    });
    act(() => {
      writing().send();
    });

    await waitFor(() => {
      expect(reach).toHaveBeenCalled();
    });

    refreshFails();

    await waitFor(() => {
      expect(writing()).toMatchObject({ draft: "", sending: false, focused: false });
    });
  });

  it.each([
    { status: 409, error: "stale_turn", notice: /The story changed/, reloads: 1 },
    { status: 400, error: "invalid_passage", notice: /can’t be sent/, reloads: 0 },
  ])("keeps the words after $error, ready to send again", async (failure) => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(failure.status, { error: failure.error })),
    );
    const { writing, refetch } = setUp(myTurn);
    act(() => {
      writing().edit("The gate creaked");
    });

    act(() => {
      writing().send();
    });

    await waitFor(() => {
      expect(writing().error ?? "").toMatch(failure.notice);
    });
    expect(writing()).toMatchObject({ sending: false, draft: "The gate creaked", ready: true });
    expect(refetch).toHaveBeenCalledTimes(failure.reloads);
    expect(reach).not.toHaveBeenCalled();
    expect(drafts.read(ME).text).toBe("The gate creaked");

    act(() => {
      writing().edit("The gate creaked open");
    });
    expect(writing().error).toBeNull();
  });

  // Pins that a passage whose reply was lost is not offered again once the story shows it.
  it("forgets a sent passage the story turns out to hold", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError("offline")));
    const { writing, show } = setUp(myTurn);
    act(() => {
      writing().edit("The gate creaked");
    });
    act(() => {
      writing().setStartsParagraph(true);
    });
    act(() => {
      writing().send();
    });
    await waitFor(() => {
      expect(writing().error ?? "").toContain("Couldn’t add your passage.");
    });

    show(withPassage(theirTurn, {}));

    expect(writing()).toMatchObject({
      draft: "",
      startsParagraph: false,
      error: null,
      turnLost: null,
    });
  });

  // Pins that a writer who closes the app after a lost reply is not offered the same words to add twice.
  it("forgets a sent passage the story holds when the page is opened again", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError("offline")));
    const first = setUp(myTurn);
    act(() => {
      first.writing().edit("The gate creaked");
    });
    act(() => {
      first.writing().send();
    });
    await waitFor(() => {
      expect(first.writing().error).not.toBeNull();
    });
    act(() => {
      first.writing().setStartsParagraph(true);
    });
    first.unmount();

    const { writing } = setUp(withPassage(theirTurn, {}));

    expect(writing()).toMatchObject({ draft: "", composing: false });
  });

  it("forgets the words when the writer leaves", () => {
    const { writing } = setUp(myTurn);
    act(() => {
      writing().edit("The gate creaked");
    });
    act(() => {
      writing().setStartsParagraph(true);
    });

    act(() => {
      writing().discard();
    });

    expect(writing()).toMatchObject({ draft: "", startsParagraph: false });
    expect(drafts.read(ME).text).toBe("");
  });
});

function setUp(view: StoryView, now = Date.now()) {
  const refetch = vi.fn<() => void>();
  let props = { view, refreshFailed: false };
  const { result, rerender, unmount } = renderHook(() =>
    useWriting({ storyId: "abc12", refetch, now, ...props }),
  );

  return {
    writing: () => result.current,
    refetch,
    unmount,
    show: (next: StoryView) => {
      props = { ...props, view: next };
      rerender();
    },
    refreshFails: () => {
      props = { ...props, refreshFailed: true };
      rerender();
    },
  };
}
