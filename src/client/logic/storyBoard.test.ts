import { describe, expect, it } from "vitest";

import type { ApiFailure } from "../api/api";
import {
  applySuggestion,
  editDraft,
  isStoryOutOfDate,
  leaveOutcome,
  sendOutcome,
  skipOutcome,
  turnLostLine,
  undoSuggestion,
} from "./storyBoard";

const GENERIC = "That didn’t work. Try again.";
const OFFLINE = "Can’t reach the server. Check your connection and try again.";

function rejected(code: Extract<ApiFailure, { type: "rejected" }>["code"]): ApiFailure {
  return { type: "rejected", status: 409, code };
}

describe("isStoryOutOfDate", () => {
  it.each<[string, ApiFailure, boolean]>([
    ["a rejected stale_turn", rejected("stale_turn"), true],
    ["a rejected not_your_turn", rejected("not_your_turn"), true],
    ["a rejected not_participant", rejected("not_participant"), true],
    ["a refused session", rejected("invalid_session_token"), true],
    ["a suspended writer", rejected("user_suspended"), true],
    [
      "left_story",
      {
        type: "left_story",
        participantId: "aaaaa",
        displayName: "Sam",
        opening: "Once.",
        openingAuthorId: "u1",
        openingIsMine: false,
        needsCopyrightTerms: false,
      },
      true,
    ],
    ["a rejected invalid_passage", rejected("invalid_passage"), false],
    ["a rejected code outside the refetch codes", rejected("story_full"), false],
    ["a network failure", { type: "network" }, false],
    [
      "an unknown code that reads like stale_turn",
      { type: "unknown_code", status: 409, code: "stale_turn" },
      false,
    ],
  ])("is %s: %s", (_name, failure, outOfDate) => {
    expect(isStoryOutOfDate(failure)).toBe(outOfDate);
  });
});

describe("sendOutcome", () => {
  it("does not say a passage wasn't added when the server has yet to answer", () => {
    expect(sendOutcome({ ok: false, failure: { type: "network" } }, true)).toEqual({
      type: "failed",
      refetch: true,
      notice:
        "The server hasn’t answered yet. Your text is kept. You can send it again, and it won’t be added twice.",
    });
  });

  it("treats an ok result as sent", () => {
    expect(sendOutcome({ ok: true, value: {} })).toEqual({ type: "sent" });
  });

  it.each<[string, ApiFailure, boolean, string]>([
    [
      "stale_turn",
      rejected("stale_turn"),
      true,
      "The story changed while you were writing. Your text is kept. Check whose turn it is, then send again.",
    ],
    [
      "not_your_turn",
      rejected("not_your_turn"),
      true,
      "It’s no longer your turn. Your text is kept in case the turn comes back to you.",
    ],
    [
      "not_participant",
      rejected("not_participant"),
      true,
      "You’re not part of this story. Join it to write.",
    ],
    [
      "invalid_passage",
      rejected("invalid_passage"),
      false,
      "That passage can’t be sent. Check that it isn’t empty or too long.",
    ],
    ["a rejected code with no message of its own", rejected("story_full"), false, GENERIC],
    [
      "a network failure",
      { type: "network" },
      false,
      "Couldn’t add your passage. Check your connection and try again.",
    ],
    ["an unknown code", { type: "unknown_code", status: 409, code: "stale_turn" }, false, GENERIC],
    [
      "left_story",
      {
        type: "left_story",
        participantId: "aaaaa",
        displayName: "Sam",
        opening: "Once.",
        openingAuthorId: "u1",
        openingIsMine: false,
        needsCopyrightTerms: false,
      },
      true,
      GENERIC,
    ],
  ])("fails on %s", (_name, failure, refetch, notice) => {
    expect(sendOutcome({ ok: false, failure })).toEqual({ type: "failed", refetch, notice });
  });

  it("says a refused passage breaks the rules, without fetching the story again", () => {
    expect(sendOutcome({ ok: false, failure: rejected("text_not_allowed") })).toEqual({
      type: "failed",
      refetch: false,
      notice: "Couldn’t add your passage. Part of it breaks the rules. Change it and try again.",
      refusesText: true,
    });
  });
});

describe("skipOutcome", () => {
  it("has no notice when the skip worked", () => {
    expect(skipOutcome({ ok: true, value: undefined })).toEqual({ notice: null });
  });

  it.each<[string, ApiFailure, string]>([
    [
      "stale_turn",
      rejected("stale_turn"),
      "The turn had already moved on, so nothing was skipped.",
    ],
    ["no_one_to_skip_to", rejected("no_one_to_skip_to"), "There’s no one else to take the turn."],
    [
      "not_participant",
      rejected("not_participant"),
      "You’re not part of this story. Join it to write.",
    ],
    ["cannot_skip_self", rejected("cannot_skip_self"), "You can’t skip your own turn."],
    ["a rejected code with no message of its own", rejected("story_full"), GENERIC],
    ["a network failure", { type: "network" }, OFFLINE],
  ])("explains %s", (_name, failure, notice) => {
    expect(skipOutcome({ ok: false, failure })).toEqual({ notice });
  });
});

describe("leaveOutcome", () => {
  it("treats an ok result as left", () => {
    expect(leaveOutcome({ ok: true, value: undefined })).toEqual({ type: "left" });
  });

  it.each<[string, ApiFailure, boolean, string]>([
    [
      "stale_turn",
      rejected("stale_turn"),
      true,
      "The story changed just now. Check who has the turn, then try again.",
    ],
    ["not_participant", rejected("not_participant"), true, "You’re not part of this story."],
    ["a rejected code with no message of its own", rejected("story_full"), false, GENERIC],
    ["a network failure", { type: "network" }, false, OFFLINE],
    [
      "left_story",
      {
        type: "left_story",
        participantId: "aaaaa",
        displayName: "Sam",
        opening: "Once.",
        openingAuthorId: "u1",
        openingIsMine: false,
        needsCopyrightTerms: false,
      },
      true,
      GENERIC,
    ],
  ])("fails on %s", (_name, failure, refetch, error) => {
    expect(leaveOutcome({ ok: false, failure })).toEqual({ type: "failed", refetch, error });
  });
});

describe("editDraft", () => {
  it("sets the text and keeps the words a suggestion replaced", () => {
    expect(editDraft({ draft: "Two.", replacedDraft: "Mine" }, "Two!")).toEqual({
      draft: "Two!",
      replacedDraft: "Mine",
    });
  });
});

describe("applySuggestion", () => {
  it.each<[string, string, string | null]>([
    ["an empty draft", "", null],
    ["a whitespace-only draft", "  \n ", null],
    ["a draft equal to the suggestion", "Two.", null],
    ["an ordinary draft", "My own words", "My own words"],
    ["a draft that differs from the suggestion only in spacing", "Two. ", "Two. "],
  ])(
    "with %s, replaces it with the suggestion and keeps %j to bring back",
    (_name, draft, replaced) => {
      expect(applySuggestion({ draft, replacedDraft: null }, "Two.")).toEqual({
        draft: "Two.",
        replacedDraft: replaced,
      });
    },
  );

  it("keeps the writer's own words when a second suggestion replaces the first", () => {
    expect(applySuggestion({ draft: "One.", replacedDraft: "Mine" }, "Two.")).toEqual({
      draft: "Two.",
      replacedDraft: "Mine",
    });
  });
});

describe("undoSuggestion", () => {
  it("restores the replaced draft and has nothing more to bring back", () => {
    expect(undoSuggestion({ draft: "Two.", replacedDraft: "My own words" })).toEqual({
      draft: "My own words",
      replacedDraft: null,
    });
  });

  it("leaves the draft alone when nothing was replaced", () => {
    expect(undoSuggestion({ draft: "Two.", replacedDraft: null })).toEqual({
      draft: "Two.",
      replacedDraft: null,
    });
  });

  it("restores a replaced blank-looking draft as it was", () => {
    expect(undoSuggestion({ draft: "Two.", replacedDraft: "" })).toEqual({
      draft: "",
      replacedDraft: null,
    });
  });

  it("does nothing the second time", () => {
    const once = undoSuggestion({ draft: "Two.", replacedDraft: "My own words" });

    expect(undoSuggestion(once)).toEqual({ draft: "My own words", replacedDraft: null });
  });

  it("still brings the words back after the suggestion was edited", () => {
    const picked = applySuggestion({ draft: "Mine", replacedDraft: null }, "Two.");

    expect(undoSuggestion(editDraft(picked, "Two.!"))).toEqual({
      draft: "Mine",
      replacedDraft: null,
    });
  });
});

describe("turnLostLine", () => {
  const now = 1_000_000;

  it.each([
    ["at the end of the turn's time", now],
    ["just before it, when the clocks disagree a little", now + 14_999],
  ])("blames the time %s", (_name, endedAt) => {
    expect(turnLostLine(endedAt, now)).toBe(
      "Your time ran out. Your text is kept for your next turn.",
    );
  });

  it.each([
    ["there was time left", now + 15_000],
    ["the turn had no end", null],
  ])("says only that the turn passed when %s", (_name, endedAt) => {
    expect(turnLostLine(endedAt, now)).toBe(
      "Your turn passed. Your text is kept for your next turn.",
    );
  });
});
