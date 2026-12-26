import { describe, expect, it } from "vitest";

import type { PlainErrorCode } from "../../shared/api";
import { MAX_DISPLAY_NAME_LENGTH } from "../../shared/validation";
import type { ApiFailure } from "../api/api";
import { nameHint, nameRefusal, nameStep, nameToSend, type UserNameLoad } from "./userName";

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
  it("sends the trimmed name when the user has none", () => {
    expect(nameToSend(unnamed, "  Sam ")).toEqual({ ok: true, request: { displayName: "Sam" } });
  });

  it("sends no name when the user already has one, whatever was typed", () => {
    expect(nameToSend(named, "Sam")).toEqual({ ok: true, request: {} });
  });

  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["x".repeat(MAX_DISPLAY_NAME_LENGTH + 1), "too_long"],
  ] as const)("refuses %j for a user with no name (%s)", (typed, problem) => {
    expect(nameToSend(unnamed, typed)).toEqual({ ok: false, problem });
  });
});

function rejected(code: PlainErrorCode): ApiFailure {
  return { type: "rejected", status: 400, code };
}

describe("nameRefusal", () => {
  it("offers a sign-in for a taken name, which may be the user's own", () => {
    expect(nameRefusal(rejected("name_taken"), false)).toEqual({
      problem: {
        message: "That name is taken. Pick another, or sign in if it’s yours.",
        offersSignIn: true,
      },
      isStale: false,
    });
  });

  it("offers no sign-in to someone signed in", () => {
    expect(nameRefusal(rejected("name_taken"), true)).toEqual({
      problem: { message: "That name is taken. Pick another.", offersSignIn: false },
      isStale: false,
    });
  });

  it("says a name the content filter refused breaks the rules, and keeps the field", () => {
    const failure: ApiFailure = {
      type: "rejected",
      status: 400,
      code: "text_not_allowed",
      field: "displayName",
    };

    expect(nameRefusal(failure, false)).toEqual({
      problem: {
        message: "That name breaks the rules. Pick another.",
        offersSignIn: false,
      },
      isStale: false,
    });
  });

  it("leaves a refused opening to the form", () => {
    const failure: ApiFailure = {
      type: "rejected",
      status: 400,
      code: "text_not_allowed",
      field: "opening",
    };

    expect(nameRefusal(failure, false)).toBeNull();
  });

  it.each(["bad_request", "invalid_display_name"] as const)(
    "takes %s to mean that the form was wrong about the name",
    (code) => {
      expect(nameRefusal(rejected(code), false)).toEqual({
        problem: { message: "Check your name and try again.", offersSignIn: false },
        isStale: true,
      });
    },
  );

  it.each([
    ["another refusal", rejected("story_full")],
    ["an unknown code", { type: "unknown_code", status: 400, code: "bad_request" }],
    ["a network failure", { type: "network" }],
  ] as const)("is null for %s", (_case, failure) => {
    expect(nameRefusal(failure, false)).toBeNull();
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
    const hint = nameHint(typed);

    expect(hint.isOver).toBe(isOver);
    expect(hint.text).toMatch(text);
  });
});
