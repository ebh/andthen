import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PassageView, StoryView } from "../../shared/api";
import type { AddedPassage } from "../logic/withPassageAdded";
import { announcement } from "../platform/platformAnnounce";
import { onPassageAdded } from "../services/addedPassages";
import { drafts } from "../services/drafts";
import { STORY_WAIT_LIMIT_MS } from "../services/requestLimit";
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

  describe("a passage refused for the terms of service", () => {
    it("asks for them, keeps the words and does not count them as sent", async () => {
      vi.stubGlobal("fetch", refuseForTerms());
      const { writing, onTermsMissing } = setUp(myTurn);
      act(() => {
        writing().edit("The gate creaked");
      });

      await act(async () => {
        writing().send();
        await Promise.resolve();
      });

      expect(onTermsMissing).toHaveBeenCalledOnce();
      expect(writing()).toMatchObject({ draft: "The gate creaked", sending: false, error: null });
      expect(drafts.read(myTurn.me)).toMatchObject({ text: "The gate creaked", sentAfter: null });
    });

    it("sends nothing after agreeing if the turn has passed, and keeps the words", async () => {
      const fetchMock = refuseForTerms();
      vi.stubGlobal("fetch", fetchMock);
      const { writing, show } = setUp(myTurn);
      act(() => {
        writing().edit("The gate creaked");
      });
      await act(async () => {
        writing().send();
        await Promise.resolve();
      });

      show(theirTurn);
      act(() => {
        writing().sendAgreed();
      });

      expect(fetchMock).toHaveBeenCalledOnce();
      expect(writing()).toMatchObject({ draft: "The gate creaked", sending: false });
      expect(writing().turnLost).not.toBeNull();
    });

    it("asks no more when refused again after agreeing", async () => {
      const fetchMock = refuseForTerms();
      vi.stubGlobal("fetch", fetchMock);
      const { writing, onTermsMissing, onTermsRefusedAgain } = setUp(myTurn);
      act(() => {
        writing().edit("The gate creaked");
      });

      await act(async () => {
        writing().sendAgreed();
        await Promise.resolve();
      });

      expect(fetchMock).toHaveBeenCalledOnce();
      expect(onTermsMissing).not.toHaveBeenCalled();
      expect(onTermsRefusedAgain).toHaveBeenCalledOnce();
      expect(writing()).toMatchObject({ draft: "The gate creaked", error: null, sending: false });
      expect(drafts.read(ME).sentAfter).toBeNull();
    });

    // Pins that a refusal never puts words back over what has happened to the draft meanwhile.
    it.each([
      {
        name: "another tab saved newer words",
        meanwhile: () => {
          drafts.save(ME, { text: "Newer words", startsParagraph: true, sentAfter: null });
        },
        left: "Newer words",
        error: "Couldn’t add your passage. Try again.",
      },
      {
        name: "a sign-out cleared the drafts",
        meanwhile: () => {
          drafts.clearAll();
        },
        left: "",
        error: null,
      },
    ])("keeps what is stored, and asks for nothing, when $name", async (step) => {
      const reply = Promise.withResolvers<Response>();
      vi.stubGlobal(
        "fetch",
        vi.fn<typeof fetch>(() => reply.promise),
      );
      const { writing, onTermsMissing } = setUp(myTurn);
      act(() => {
        writing().edit("The gate creaked");
      });
      act(() => {
        writing().send();
      });
      act(step.meanwhile);

      await act(async () => {
        reply.resolve(
          Response.json({ error: "legal_document_acceptance_missing" }, { status: 403 }),
        );
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(writing().sending).toBe(false);
      });
      expect(writing()).toMatchObject({ draft: step.left, error: step.error });
      expect(drafts.read(ME).text).toBe(step.left);
      expect(onTermsMissing).not.toHaveBeenCalled();
    });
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

  // Pins that the story's page hears of the passage before it loads again, so that a load which fails
  // cannot make the words look lost.
  it("tells the page about the passage before it asks for the story again", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse(201, { passageId: "c2" })),
    );
    const { writing, refetch } = setUp(myTurn);
    const heard: AddedPassage[] = [];
    const stop = onPassageAdded((added) => {
      expect(refetch).not.toHaveBeenCalled();
      heard.push(added);
    });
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
      expect(refetch).toHaveBeenCalledOnce();
    });
    stop();
    expect(heard).toEqual([
      {
        storyId: "abc12",
        participantId: ME,
        turnVersion: myTurn.turn.version,
        passageId: "c2",
        text: "The gate creaked",
        startsParagraph: true,
      },
    ]);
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

  describe("when the server takes too long to answer a send", () => {
    const NOT_ANSWERED = /hasn’t answered yet.*won’t be added twice/;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("stops waiting, keeps the words and looks whether the story has them", async () => {
      const { writing, refetch, show } = await sendAndWait();

      expect(writing()).toMatchObject({ sending: false, draft: "The gate creaked", ready: true });
      expect(writing().error).toMatch(NOT_ANSWERED);
      expect(refetch).toHaveBeenCalledOnce();

      show({ ...myTurn });
      expect(writing().error).toMatch(NOT_ANSWERED);
      show(withPassage(theirTurn, {}));
      expect(writing()).toMatchObject({ draft: "", composing: false, error: null });
    });

    // The writer may be typing by then, so no terms page opens under them.
    it("asks for no terms when the refusal for them comes after the limit", async () => {
      const { writing, answer, onTermsMissing } = await sendAndWait();

      await answer(0, jsonResponse(403, { error: "legal_document_acceptance_missing" }));

      expect(onTermsMissing).not.toHaveBeenCalled();
      expect(writing()).toMatchObject({
        draft: "The gate creaked",
        error: "Couldn’t add your passage. Try again.",
      });
    });

    // Pins that the page says the terms have changed once, where it offers the newer build, and not again
    // as a failure to add the passage.
    it("leaves the words about changed terms to the page when the resend is refused late", async () => {
      const { writing, answer, onTermsRefusedAgain } = await sendAndWait({ agreed: true });

      await answer(0, jsonResponse(403, { error: "legal_document_acceptance_missing" }));

      expect(onTermsRefusedAgain).toHaveBeenCalledOnce();
      expect(writing()).toMatchObject({ draft: "The gate creaked", error: null });
    });

    it("takes an answer that comes after the limit", async () => {
      const { writing, answer, refetch, show } = await sendAndWait();

      await answer(0, jsonResponse(201, { passageId: "c2" }));

      expect(refetch).toHaveBeenCalledTimes(2);
      expect(drafts.read(ME).text).toBe("");
      // The writer may have read past it by now, and an older mark would take the newer one's place.
      expect(reach).not.toHaveBeenCalled();
      show(withPassage(theirTurn, {}));
      expect(writing()).toMatchObject({ draft: "", composing: false, error: null });
    });

    // Pins that words the writer has changed are not taken for the ones the server has.
    it.each([
      { after: "", resend: false },
      { after: " and after a second send that is refused", resend: true },
    ])("keeps words changed since the send when it is answered late$after", async ({ resend }) => {
      const { writing, answer, show } = await sendAndWait();
      act(() => {
        writing().edit("The gate creaked twice");
      });
      if (resend) {
        act(() => {
          writing().send();
        });
        await answer(1, jsonResponse(409, { error: "stale_turn" }));
      }

      await answer(0, jsonResponse(201, { passageId: "c2" }));
      show(withPassage(theirTurn, {}));

      expect(writing()).toMatchObject({ draft: "The gate creaked twice", composing: true });
      expect(drafts.read(ME).text).toBe("The gate creaked twice");
    });

    // Pins that the line does not go on saying the server hasn't answered once it has.
    it.each([
      { refusal: "a server error", status: 500, error: "internal_error", loads: 1 },
      { refusal: "a refused session", status: 401, error: "invalid_session_token", loads: 2 },
    ])("says what $refusal means when it comes late", async ({ status, error, loads }) => {
      const { writing, answer, refetch } = await sendAndWait();

      await answer(0, jsonResponse(status, { error }));

      expect(writing().draft).toBe("The gate creaked");
      expect(writing().error).not.toBeNull();
      expect(writing().error).not.toMatch(NOT_ANSWERED);
      expect(refetch).toHaveBeenCalledTimes(loads);
    });

    it("keeps saying the server hasn't answered when the connection drops", async () => {
      const { writing, drop } = await sendAndWait();

      await drop(0);

      expect(writing().error).toMatch(NOT_ANSWERED);
    });

    it("shows no late refusal once the words have changed", async () => {
      const { writing, answer } = await sendAndWait();
      act(() => {
        writing().edit("The gate creaked twice");
      });

      await answer(0, jsonResponse(500, { error: "internal_error" }));

      expect(writing().error).toBeNull();
    });

    it("says a late refusal of the text once the page shows it", async () => {
      const { writing, answer, onTextRefused } = await sendAndWait();

      await answer(0, jsonResponse(400, { error: "text_not_allowed" }));

      expect(writing().textRefused).toBe(true);
      expect(onTextRefused).toHaveBeenCalledOnce();
    });

    // Pins that focus is not moved to the words for a refusal that no line tells.
    it.each<{ since: string; happens: (page: Awaited<ReturnType<typeof sendAndWait>>) => void }>([
      {
        since: "the words changed",
        happens: ({ writing }) => {
          writing().edit("The gate creaked twice");
        },
      },
      {
        since: "they were sent again",
        happens: ({ writing }) => {
          writing().send();
        },
      },
      {
        since: "the turn passed",
        happens: ({ show }) => {
          show(theirTurn);
        },
      },
    ])("says no late refusal of the text once $since", async ({ happens }) => {
      const page = await sendAndWait();
      act(() => {
        happens(page);
      });

      await page.answer(0, jsonResponse(400, { error: "text_not_allowed" }));

      expect(page.writing().textRefused).toBe(false);
      expect(page.onTextRefused).not.toHaveBeenCalled();
    });

    // Pins that a second try cannot add the passage twice: it names the turn the first one named, so the
    // server refuses whichever comes second, and the story then shows the one that is there.
    it.each([
      { order: "first", answered: ["added", "refused"] },
      { order: "last", answered: ["refused", "added"] },
    ] as const)(
      "adds the words once when the first send is answered $order",
      async ({ answered }) => {
        const { writing, answer, sent, show } = await sendAndWait();
        const answers = {
          added: () => answer(0, jsonResponse(201, { passageId: "c2" })),
          refused: () => answer(1, jsonResponse(409, { error: "stale_turn" })),
        };
        act(() => {
          writing().send();
        });
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(sent).toHaveLength(2);
        expect(sent[1]).toBe(sent[0]);

        await answers[answered[0]]();
        await answers[answered[1]]();
        show(withPassage(theirTurn, {}));

        expect(writing()).toMatchObject({
          draft: "",
          composing: false,
          sending: false,
          error: null,
          turnLost: null,
        });
        expect(drafts.read(ME).text).toBe("");
      },
    );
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

// Pins that a refusal of the words stays with them, whatever else about the passage changes.
it("keeps a refusal of the passage until its text changes", async () => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(Response.json({ error: "text_not_allowed" }, { status: 400 })),
  );
  const { writing, onTextRefused } = setUp(myTurn);
  act(() => {
    writing().edit("The gate creaked");
  });
  await act(async () => {
    writing().send();
    await Promise.resolve();
  });
  await waitFor(() => {
    expect(writing().textRefused).toBe(true);
  });
  expect(onTextRefused).toHaveBeenCalledOnce();

  act(() => {
    writing().setStartsParagraph(true);
  });
  expect(writing().textRefused).toBe(true);
  act(() => {
    writing().edit("The gate creaked open");
  });

  expect(writing()).toMatchObject({ error: null, textRefused: false });
});

const refuseForTerms = () =>
  vi.fn<typeof fetch>(() =>
    Promise.resolve(Response.json({ error: "legal_document_acceptance_missing" }, { status: 403 })),
  );

function setUp(view: StoryView, now = Date.now()) {
  const refetch = vi.fn<() => void>();
  const onTermsMissing = vi.fn<() => void>();
  const onTermsRefusedAgain = vi.fn<() => void>();
  const onTextRefused = vi.fn<() => void>();
  let shown = view;
  const { result, rerender, unmount } = renderHook(() =>
    useWriting({
      storyId: "abc12",
      refetch,
      onTermsMissing,
      onTermsRefusedAgain,
      onTextRefused,
      now,
      view: shown,
    }),
  );

  return {
    writing: () => result.current,
    refetch,
    onTermsMissing,
    onTermsRefusedAgain,
    onTextRefused,
    unmount,
    show: (next: StoryView) => {
      shown = next;
      rerender();
    },
  };
}

/** Sends "The gate creaked" and waits past the limit, with each send's reply held. */
async function sendAndWait({ agreed } = { agreed: false }) {
  const replies = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>()];
  const sent: unknown[] = [];
  vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => {
    sent.push(init?.body);

    return replies[sent.length - 1]?.promise;
  });
  const page = setUp(myTurn);
  act(() => {
    page.writing().edit("The gate creaked");
  });
  act(() => {
    if (agreed) {
      page.writing().sendAgreed();
    } else {
      page.writing().send();
    }
  });
  await act(() => vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS - 1));
  expect(page.writing().sending).toBe(true);
  await act(() => vi.advanceTimersByTimeAsync(1));

  const answer = (send: number, response: Response) =>
    act(async () => {
      replies[send]?.resolve(response);
      await vi.advanceTimersByTimeAsync(0);
    });

  const drop = (send: number) =>
    act(async () => {
      replies[send]?.reject(new TypeError("offline"));
      await vi.advanceTimersByTimeAsync(0);
    });

  return { ...page, sent, answer, drop };
}
