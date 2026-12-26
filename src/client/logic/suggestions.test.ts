import { describe, expect, it } from "vitest";

import type { ApiFailure } from "../api/api";
import { consentNotSaved, suggestionsAnnouncement, suggestionsOutcome } from "./suggestions";

describe("suggestionsAnnouncement", () => {
  it.each([
    [1, "1 suggestion"],
    [2, "2 suggestions"],
    [3, "3 suggestions"],
  ])("says how many arrived: %i", (count, said) => {
    expect(suggestionsAnnouncement(count)).toBe(said);
  });
});

describe("consentNotSaved", () => {
  // Pins that a failure with no known cause says that the choice was not kept.
  it.each<[string, ApiFailure, string]>([
    [
      "a server error",
      { type: "rejected", status: 500, code: "internal_error" },
      "Couldn’t save your choice. Try again.",
    ],
    [
      "a network failure",
      { type: "network" },
      "Can’t reach the server. Check your connection and try again.",
    ],
  ])("explains %s", (_name, failure, message) => {
    expect(consentNotSaved(failure)).toBe(message);
  });
});

describe("suggestionsOutcome", () => {
  it("shows the suggestions when the request worked", () => {
    const suggestions: [string, string, string] = ["One.", "Two.", "Three."];

    expect(suggestionsOutcome({ ok: true, value: { suggestions } })).toEqual({
      state: { type: "shown", suggestions },
      refetch: false,
    });
  });

  // Pins that the refusal asks for the yes rather than reading as a failure to try again.
  it("asks for consent when the server wants it", () => {
    const failure: ApiFailure = {
      type: "rejected",
      status: 403,
      code: "suggestion_consent_missing",
    };

    expect(suggestionsOutcome({ ok: false, failure })).toEqual({
      state: { type: "consent", saving: false, error: null },
      refetch: false,
    });
  });

  it.each<[string, ApiFailure, string, boolean]>([
    [
      "the hourly limit",
      { type: "rejected", status: 429, code: "ai_rate_limited" },
      "used your suggestions for this hour",
      false,
    ],
    [
      "the AI being down",
      { type: "rejected", status: 503, code: "ai_unavailable" },
      "aren’t available right now",
      false,
    ],
    [
      "a lost turn",
      { type: "rejected", status: 403, code: "not_your_turn" },
      "It’s no longer your turn.",
      true,
    ],
    [
      "a refused session",
      { type: "rejected", status: 401, code: "invalid_session_token" },
      "Couldn’t check that you’re signed in",
      true,
    ],
    ["a network failure", { type: "network" }, "Can’t reach the server", false],
  ])("fails with a message for %s", (_name, failure, text, refetch) => {
    const outcome = suggestionsOutcome({ ok: false, failure });

    expect(outcome.state.type).toBe("failed");
    expect(outcome.state.type === "failed" && outcome.state.message).toContain(text);
    expect(outcome.refetch).toBe(refetch);
  });
});
