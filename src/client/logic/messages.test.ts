import { describe, expect, it } from "vitest";

import { describeFailure, refusedTextField } from "./messages";

const GENERIC = "That didn’t work. Try again.";

describe("describeFailure", () => {
  it("explains a network failure", () => {
    expect(describeFailure({ type: "network" })).toBe(
      "Can’t reach the server. Check your connection and try again.",
    );
  });

  it("uses the screen's wording for a code it expects, else the generic message", () => {
    const failure = { type: "rejected", status: 409, code: "name_taken" } as const;

    expect(describeFailure(failure, { name_taken: "Taken." })).toBe("Taken.");
    expect(describeFailure(failure)).toBe(GENERIC);
  });

  it("uses the generic message for a code from a newer Worker", () => {
    expect(describeFailure({ type: "unknown_code", status: 418, code: "made_up" })).toBe(GENERIC);
  });

  it("says a refused session could not be checked", () => {
    expect(describeFailure({ type: "rejected", status: 401, code: "invalid_session_token" })).toBe(
      "Couldn’t check that you’re signed in. Try again.",
    );
  });

  it("tells an outdated client to reload", () => {
    expect(describeFailure({ type: "client_outdated" })).toBe(
      "This version of the app is out of date. Reload the page to update.",
    );
  });
});

describe("refusedTextField", () => {
  // A create and a join show it at the field. A passage's refusal goes by the code.
  it.each([
    ["opening", "opening"],
    ["displayName", "displayName"],
    ["passage", undefined],
  ] as const)("gives a refused %s as %s", (field, expected) => {
    expect(
      refusedTextField({ type: "rejected", status: 400, code: "text_not_allowed", field }),
    ).toBe(expected);
  });
});
