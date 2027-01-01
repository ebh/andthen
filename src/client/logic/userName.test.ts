import { describe, expect, it } from "vitest";

import type { PlainErrorCode } from "../../shared/api";
import { MAX_DISPLAY_NAME_LENGTH } from "../../shared/validation";
import type { ApiFailure } from "../api/api";
import {
  keptNameNotice,
  nameHint,
  nameRefusal,
  nameSettingView,
  nameStep,
  nameToSend,
  renamedLine,
  setsDefaultName,
  type UserNameLoad,
} from "./userName";

const loading: UserNameLoad = { type: "loading" };
const failed: UserNameLoad = { type: "failed", failure: { type: "network" } };
const unnamed: UserNameLoad = { type: "loaded", displayName: null };
const named: UserNameLoad = { type: "loaded", displayName: "Ana" };

describe("nameStep", () => {
  it.each([
    ["loading", loading, "loading"],
    ["failed", failed, "failed"],
    ["a user with no name", unnamed, "ask"],
    ["a user with a name", named, "known"],
  ] as const)("reads %s as %s", (_case, load, step) => {
    expect(nameStep(load)).toBe(step);
  });
});

describe("nameToSend", () => {
  it("sends the trimmed name of someone who had none, and no place for it", () => {
    expect(nameToSend(null, { typed: "  Sam ", useDisplayNameIn: "this_story" })).toEqual({
      ok: true,
      request: { displayName: "Sam" },
    });
  });

  it("sends the name that was filled in while it stands", () => {
    expect(nameToSend("Ana", null)).toEqual({ ok: true, request: { displayName: "Ana" } });
  });

  it("sends the name that was filled in once changed, with where it goes", () => {
    expect(nameToSend("Ana", { typed: " Sam", useDisplayNameIn: "all_stories" })).toEqual({
      ok: true,
      request: { displayName: "Sam", useDisplayNameIn: "all_stories" },
    });
  });

  it.each([
    [null, "", "empty"],
    ["Ana", "   ", "empty"],
    [null, "x".repeat(MAX_DISPLAY_NAME_LENGTH + 1), "too_long"],
  ] as const)("for a user called %j refuses %j (%s)", (known, typed, problem) => {
    expect(nameToSend(known, { typed, useDisplayNameIn: "this_story" })).toEqual({
      ok: false,
      problem,
    });
  });

  it("refuses to send nothing for someone with no name", () => {
    expect(nameToSend(null, null)).toEqual({ ok: false, problem: "empty" });
  });
});

describe("setsDefaultName", () => {
  it.each([
    ["a first name", null, undefined, true],
    ["the name that was filled in", "Ana", undefined, false],
    ["a name for one story", "Ana", "this_story", false],
    ["a name for later stories too", "Ana", "this_and_future_stories", true],
    ["a name for every story", "Ana", "all_stories", true],
  ] as const)("for %s", (_case, known, useDisplayNameIn, sets) => {
    const request = {
      displayName: "Sam",
      ...(useDisplayNameIn !== undefined && { useDisplayNameIn }),
    };

    expect(setsDefaultName(known, request)).toBe(sets);
  });
});

describe("renamedLine", () => {
  const kept = {
    storyId: "abc12",
    displayName: "Ben",
    opening: "Once.",
    openingAuthorId: "u1",
    openingIsMine: false,
  };

  it.each([
    [0, [], "New stories will use Tom."],
    [0, [kept], "No stories changed. New stories will use Tom."],
    [1, [kept], "You’re Tom in one story."],
    [3, [], "You’re Tom in 3 stories."],
  ])("for %d stories renamed and %j kept", (renamedStoryCount, storiesWithNameTaken, line) => {
    expect(renamedLine("Tom", { renamedStoryCount, storiesWithNameTaken })).toBe(line);
  });
});

describe("nameSettingView", () => {
  it.each([
    [loading, { text: "Loading…", is: "loading" }],
    [failed, { text: "Couldn’t load your name.", is: "failure" }],
    [unnamed, { text: "You haven’t chosen a name yet.", is: "fact" }],
    [named, { text: "Ana", is: "fact" }],
  ] as const)("for %j", (load, lead) => {
    expect(nameSettingView(load)).toEqual({ lead, notes: [], action: null, problem: null });
  });
});

describe("keptNameNotice", () => {
  it.each([
    [0, null],
    [1, "One story keeps your old name, because it already has a writer called Tom."],
    [2, "2 stories keep your old name, because each already has a writer called Tom."],
  ])("for %d stories says %j", (count, notice) => {
    expect(keptNameNotice("Tom", count)).toBe(notice);
  });
});

function rejected(code: PlainErrorCode): ApiFailure {
  return { type: "rejected", status: 400, code };
}

describe("nameRefusal", () => {
  const NEW_HERE = { tried: "Ben", isKnown: false, isSignedIn: false };

  it.each([
    [
      "offers a sign-in to someone new, whose own name it may be",
      NEW_HERE,
      "This story already has a writer called Ben. Pick another name, or sign in if that’s you.",
      true,
    ],
    [
      "offers no sign-in to someone signed in",
      { ...NEW_HERE, isSignedIn: true },
      "This story already has a writer called Ben. Pick another name.",
      false,
    ],
    [
      "asks someone whose name was filled in for another to use here",
      { ...NEW_HERE, isKnown: true },
      "This story already has a writer called Ben. Pick another name to use here.",
      false,
    ],
  ])("for a taken name %s", (_case, person, message, offersSignIn) => {
    expect(nameRefusal(rejected("name_taken"), person)).toEqual({ message, offersSignIn });
  });

  it.each([
    ["displayName", { message: "That name breaks the rules. Pick another.", offersSignIn: false }],
    ["opening", null],
  ] as const)("answers for a refused %s", (field, problem) => {
    const failure: ApiFailure = { type: "rejected", status: 400, code: "text_not_allowed", field };

    expect(nameRefusal(failure, NEW_HERE)).toEqual(problem);
  });

  it("asks to check a name the server can't use", () => {
    expect(nameRefusal(rejected("invalid_display_name"), NEW_HERE)).toEqual({
      message: "Check your name and try again.",
      offersSignIn: false,
    });
  });

  it.each([
    ["another refusal", rejected("story_full")],
    ["an unknown code", { type: "unknown_code", status: 400, code: "name_taken" }],
    ["a network failure", { type: "network" }],
  ] as const)("is null for %s", (_case, failure) => {
    expect(nameRefusal(failure, NEW_HERE)).toBeNull();
  });
});

describe("nameHint", () => {
  it.each([
    ["", false, /^Others see it next to your passages\./],
    ["x".repeat(MAX_DISPLAY_NAME_LENGTH), false, /^Others see it/],
    [
      "x".repeat(MAX_DISPLAY_NAME_LENGTH + 2),
      true,
      /^2 over\. Names can be at most 40 characters\.$/,
    ],
  ])("for %j is over: %s", (typed, isOver, text) => {
    const hint = nameHint(typed, false);

    expect(hint.isOver).toBe(isOver);
    expect(hint.text).toMatch(text);
  });

  it("says where to change the name, except to someone who is there", () => {
    expect(nameHint("Ana", false).text).toMatch(/ You can change it in Settings\.$/);
    expect(nameHint("Ana", true).text).toBe("Others see it next to your passages.");
  });
});
