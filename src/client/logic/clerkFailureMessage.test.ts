import { describe, expect, it } from "vitest";

import { blamesInput, clerkFailureCodes, clerkFailureMessage } from "./clerkFailureMessage";

describe("clerkFailureMessage", () => {
  it.each([
    ["form_code_incorrect", "That code isn’t right. Check it and try again."],
    ["form_password_incorrect", "That password isn’t right. Check it and try again."],
    ["form_password_pwned", "That password has appeared in a data breach. Choose a different one."],
    [
      "form_password_not_strong_enough",
      "That password is too easy to guess. Choose a different one.",
    ],
    ["form_password_validation_failed", "That password isn’t accepted. Choose a different one."],
    ["form_password_size_in_bytes_exceeded", "That password is too long. Choose a shorter one."],
    [
      "form_identifier_exists",
      "That email address already has an account. Sign in with it instead.",
    ],
    ["too_many_requests", "Too many attempts. Wait a moment, then try again."],
    ["user_locked", "This account is locked after too many wrong tries. Try again in an hour."],
    ["network_error", "Couldn’t reach the sign-in service. Try again."],
  ])("says what to do for %s", (code, message) => {
    expect(clerkFailureMessage({ code, message: "Clerk’s own text." }, "Fallback.")).toBe(message);
  });

  it("reads the code from the error list when the top-level code is generic", () => {
    const failure = {
      code: "api_response_error",
      errors: [{ code: "unknown_code" }, { code: "form_code_incorrect" }],
    };

    expect(clerkFailureMessage(failure, "Fallback.")).toBe(
      "That code isn’t right. Check it and try again.",
    );
  });

  it.each([
    ["email_address", "That email address doesn’t look right. Check it and try again."],
    ["identifier", "That email address doesn’t look right. Check it and try again."],
    ["code", "That code doesn’t look right. Check it and try again."],
  ])("says what is wrong with the %s field when its format is invalid", (paramName, message) => {
    const failure = {
      code: "form_param_format_invalid",
      errors: [{ code: "form_param_format_invalid", meta: { paramName } }],
    };

    expect(clerkFailureMessage(failure, "Fallback.")).toBe(message);
  });

  it("falls back for an invalid format when the field is not known", () => {
    expect(clerkFailureMessage({ code: "form_param_format_invalid" }, "Fallback.")).toBe(
      "Fallback.",
    );
  });

  it("finds a mapped code even when another entry has no code", () => {
    const failure = { code: "form_code_incorrect", errors: [{}] };

    expect(clerkFailureMessage(failure, "Fallback.")).toBe(
      "That code isn’t right. Check it and try again.",
    );
  });

  it("has no sentence for a name every object inherits", () => {
    expect(clerkFailureMessage({ code: "constructor" }, "Fallback.")).toBe("Fallback.");
  });

  it("lists every code at the top level and in the error list", () => {
    expect(clerkFailureCodes({ code: "a", errors: [{ code: "b" }, {}, { code: "c" }] })).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(clerkFailureCodes("boom")).toEqual([]);
  });

  it.each([
    ["a code with no sentence", { code: "other", message: "Clerk’s own text." }],
    ["an error with no code", { message: "Clerk’s own text." }],
    ["something that is not an object", "boom"],
  ])("falls back for %s, never showing Clerk's text", (_name, failure) => {
    expect(clerkFailureMessage(failure, "Fallback.")).toBe("Fallback.");
  });
});

describe("blamesInput", () => {
  it.each([
    ["a form code", { code: "form_code_incorrect" }, true],
    [
      "a form code in the error list",
      { code: "api_response_error", errors: [{ code: "form_password_pwned" }] },
      true,
    ],
    ["too many requests", { code: "too_many_requests" }, false],
    ["a network failure", { code: "network_error" }, false],
    ["a code that only mentions a form", { code: "platform_form_error" }, false],
    ["something that is not a failure", "boom", false],
  ])("answers for %s", (_name, failure, blamed) => {
    expect(blamesInput(failure)).toBe(blamed);
  });
});
