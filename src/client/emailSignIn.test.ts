import { describe, expect, it, vi } from "vitest";

import { clerk, resetClerk } from "../ui/clerkStub";
import {
  MIN_PASSWORD_LENGTH,
  finishSignIn,
  finishSignUp,
  submitStep,
  type EmailFields,
  type EmailStep,
  startSignIn,
  startSignUp,
  type ClerkFailure,
} from "./emailSignIn";

const rejected = (code: string, longMessage?: string): Promise<{ error: ClerkFailure }> =>
  Promise.resolve({ error: { code, message: "short message", longMessage } });

const longPassword = "p".repeat(MIN_PASSWORD_LENGTH);
const refuse = () => rejected("x", "Nope.");

describe("startSignIn", () => {
  it("emails a code to an address that has an account", async () => {
    resetClerk();

    await expect(startSignIn(clerk.signInAttempt, "a@example.com")).resolves.toEqual({
      type: "code_sent",
    });
    expect(clerk.signInAttempt.create).toHaveBeenCalledWith({ identifier: "a@example.com" });
    expect(clerk.signInAttempt.emailCode.sendCode).toHaveBeenCalledOnce();
  });

  // Pins the one failure that is not a failure: an address with no account goes on to sign-up.
  // Without it a new reader would see an error where the password step belongs.
  it("reports an address with no account without sending a code", async () => {
    resetClerk();
    vi.mocked(clerk.signInAttempt.create).mockImplementation(() =>
      rejected("form_identifier_not_found"),
    );

    await expect(startSignIn(clerk.signInAttempt, "a@example.com")).resolves.toEqual({
      type: "no_account",
    });
    expect(clerk.signInAttempt.emailCode.sendCode).not.toHaveBeenCalled();
  });

  // Pins that the code is read from Clerk's `errors` list too: a real API error carries the
  // specific code there, and its top-level code is generic. Without it a new reader sees an error.
  it("finds a missing account in the error list of a Clerk API error", async () => {
    resetClerk();
    vi.mocked(clerk.signInAttempt.create).mockResolvedValue({
      error: {
        code: "api_response_error",
        message: "Couldn't find your account.",
        errors: [{ code: "form_identifier_not_found" }],
      },
    });

    await expect(startSignIn(clerk.signInAttempt, "a@example.com")).resolves.toEqual({
      type: "no_account",
    });
  });

  it("shows Clerk's long message when the address is refused, else its short one", async () => {
    resetClerk();
    vi.mocked(clerk.signInAttempt.create).mockImplementation(() =>
      rejected("form_param_format_invalid", "That address is not valid."),
    );

    await expect(startSignIn(clerk.signInAttempt, "nope")).resolves.toEqual({
      type: "failed",
      message: "That address is not valid.",
    });

    vi.mocked(clerk.signInAttempt.create).mockImplementation(() => rejected("other"));

    await expect(startSignIn(clerk.signInAttempt, "nope")).resolves.toEqual({
      type: "failed",
      message: "short message",
    });
  });

  it("fails when the code can't be sent", async () => {
    resetClerk();
    vi.mocked(clerk.signInAttempt.emailCode.sendCode).mockImplementation(() =>
      rejected("too_many_requests", "Too many tries."),
    );

    await expect(startSignIn(clerk.signInAttempt, "a@example.com")).resolves.toEqual({
      type: "failed",
      message: "Too many tries.",
    });
  });
});

describe("startSignUp", () => {
  it("makes the account and emails a code", async () => {
    resetClerk();

    await expect(startSignUp(clerk.signUpAttempt, "a@example.com", longPassword)).resolves.toEqual({
      type: "code_sent",
    });
    expect(clerk.signUpAttempt.password).toHaveBeenCalledWith({
      emailAddress: "a@example.com",
      password: longPassword,
    });
    expect(clerk.signUpAttempt.verifications.sendEmailCode).toHaveBeenCalledOnce();
  });

  // Pins the length check made before the call, which saves a round trip and names the limit.
  it("refuses a password one character short without calling Clerk", async () => {
    resetClerk();

    await expect(
      startSignUp(clerk.signUpAttempt, "a@example.com", longPassword.slice(1)),
    ).resolves.toEqual({
      type: "failed",
      message: `The password needs at least ${MIN_PASSWORD_LENGTH.toString()} characters.`,
    });
    expect(clerk.signUpAttempt.password).not.toHaveBeenCalled();
  });

  it("fails when Clerk refuses the account or the code", async () => {
    resetClerk();
    vi.mocked(clerk.signUpAttempt.password).mockImplementation(() =>
      rejected("form_password_pwned", "That password has leaked."),
    );

    await expect(startSignUp(clerk.signUpAttempt, "a@example.com", longPassword)).resolves.toEqual({
      type: "failed",
      message: "That password has leaked.",
    });

    resetClerk();
    vi.mocked(clerk.signUpAttempt.verifications.sendEmailCode).mockImplementation(() =>
      rejected("too_many_requests", "Too many tries."),
    );

    await expect(startSignUp(clerk.signUpAttempt, "a@example.com", longPassword)).resolves.toEqual({
      type: "failed",
      message: "Too many tries.",
    });
  });
});

describe("finishSignIn and finishSignUp", () => {
  it("sign in once the code is right and the session is made active", async () => {
    resetClerk();

    await expect(finishSignIn(clerk.signInAttempt, "424242")).resolves.toEqual({
      type: "signed_in",
    });
    expect(clerk.signInAttempt.emailCode.verifyCode).toHaveBeenCalledWith({ code: "424242" });
    expect(clerk.signInAttempt.finalize).toHaveBeenCalledOnce();

    await expect(finishSignUp(clerk.signUpAttempt, "424242")).resolves.toEqual({
      type: "signed_in",
    });
    expect(clerk.signUpAttempt.verifications.verifyEmailCode).toHaveBeenCalledWith({
      code: "424242",
    });
    expect(clerk.signUpAttempt.finalize).toHaveBeenCalledOnce();
  });

  // Pins that a wrong code stops before `finalize`, so no session starts on a failed check.
  it("fail on a wrong code without making a session active", async () => {
    resetClerk();
    vi.mocked(clerk.signInAttempt.emailCode.verifyCode).mockImplementation(() =>
      rejected("form_code_incorrect", "Incorrect code."),
    );
    vi.mocked(clerk.signUpAttempt.verifications.verifyEmailCode).mockImplementation(() =>
      rejected("form_code_incorrect", "Incorrect code."),
    );

    await expect(finishSignIn(clerk.signInAttempt, "000000")).resolves.toEqual({
      type: "failed",
      message: "Incorrect code.",
    });
    await expect(finishSignUp(clerk.signUpAttempt, "000000")).resolves.toEqual({
      type: "failed",
      message: "Incorrect code.",
    });
    expect(clerk.signInAttempt.finalize).not.toHaveBeenCalled();
    expect(clerk.signUpAttempt.finalize).not.toHaveBeenCalled();
  });

  it("fail when Clerk can't make the session active", async () => {
    resetClerk();
    vi.mocked(clerk.signInAttempt.finalize).mockImplementation(() =>
      rejected("session_exists", "Already signed in."),
    );

    await expect(finishSignIn(clerk.signInAttempt, "424242")).resolves.toEqual({
      type: "failed",
      message: "Already signed in.",
    });
  });
});

describe("submitStep", () => {
  const fields: EmailFields = {
    email: " a@example.com ",
    password: longPassword,
    code: " 424242 ",
  };
  const attempts = { signIn: clerk.signInAttempt, signUp: clerk.signUpAttempt };
  const emailStep: EmailStep = { type: "email" };
  const passwordStep: EmailStep = { type: "password" };
  const signInCode: EmailStep = { type: "code", flow: "sign-in" };
  const signUpCode: EmailStep = { type: "code", flow: "sign-up" };

  // Pins each step's way forward and, on a failure, that the step stays and shows Clerk's message.
  // Without it a failed call could move the reader on, or leave them with no message.
  it.each([
    ["an address with an account", emailStep, "sign-in code", signInCode, null],
    ["an address with no account", emailStep, "no account", passwordStep, null],
    ["a failed address", emailStep, "email failed", emailStep, "Nope."],
    ["a good password", passwordStep, "ok", signUpCode, null],
    ["a refused password", passwordStep, "password failed", passwordStep, "Nope."],
    ["a right sign-in code", signInCode, "ok", signInCode, null],
    ["a wrong sign-in code", signInCode, "code failed", signInCode, "Nope."],
    ["a right sign-up code", signUpCode, "ok", signUpCode, null],
    ["a wrong sign-up code", signUpCode, "code failed", signUpCode, "Nope."],
  ] as const)("moves on from %s as expected", async (_name, step, setup, expectedStep, error) => {
    resetClerk();
    if (setup === "no account") {
      vi.mocked(clerk.signInAttempt.create).mockImplementation(() =>
        rejected("form_identifier_not_found"),
      );
    } else if (setup === "email failed") {
      vi.mocked(clerk.signInAttempt.create).mockImplementation(refuse);
    } else if (setup === "password failed") {
      vi.mocked(clerk.signUpAttempt.password).mockImplementation(refuse);
    } else if (setup === "code failed") {
      vi.mocked(clerk.signInAttempt.emailCode.verifyCode).mockImplementation(refuse);
      vi.mocked(clerk.signUpAttempt.verifications.verifyEmailCode).mockImplementation(refuse);
    }

    await expect(submitStep(step, fields, attempts)).resolves.toEqual({
      step: expectedStep,
      error,
    });
  });

  it("trims the address and the code before calling Clerk", async () => {
    resetClerk();

    await submitStep(emailStep, fields, attempts);
    await submitStep(signInCode, fields, attempts);

    expect(clerk.signInAttempt.create).toHaveBeenCalledWith({ identifier: "a@example.com" });
    expect(clerk.signInAttempt.emailCode.verifyCode).toHaveBeenCalledWith({ code: "424242" });
  });
});
