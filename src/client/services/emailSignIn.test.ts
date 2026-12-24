import { describe, expect, it, vi } from "vitest";

import { clerk, resetClerk } from "../../ui/testing/clerkStub";
import {
  MIN_PASSWORD_LENGTH,
  finishSignIn,
  finishSignUp,
  submitStep,
  type EmailFields,
  type EmailStep,
  startSignIn,
  startSignUp,
  sendNewCode,
  signInWithPassword,
  type ClerkFailure,
} from "./emailSignIn";

const rejected = (code: string, longMessage?: string): Promise<{ error: ClerkFailure }> =>
  Promise.resolve({ error: { code, message: "short message", longMessage } });

const longPassword = "p".repeat(MIN_PASSWORD_LENGTH);
// A mapped code, so a message hard-coded in place of the mapping would not match.
const refuse = () => rejected("too_many_requests", "Clerk’s own text.");
const REFUSED = {
  type: "failed",
  message: "Too many attempts. Wait a moment, then try again.",
  isInputWrong: false,
} as const;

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
        message: "Couldn’t find your account.",
        errors: [{ code: "form_identifier_not_found" }],
      },
    });

    await expect(startSignIn(clerk.signInAttempt, "a@example.com")).resolves.toEqual({
      type: "no_account",
    });
  });

  // Pins the store reviewer's account, which Clerk lets in by password alone. Clerk reports success
  // when asked to email it a code but sends none, so without this the reviewer waits for nothing.
  it("asks a password-only account for its password without sending a code", async () => {
    resetClerk();
    clerk.signInAttempt.supportedFirstFactors = [{ strategy: "password" }];

    await expect(startSignIn(clerk.signInAttempt, "a@example.com")).resolves.toEqual({
      type: "needs_password",
    });
    expect(clerk.signInAttempt.emailCode.sendCode).not.toHaveBeenCalled();
  });

  it("emails a code to an account that has no password", async () => {
    resetClerk();
    clerk.signInAttempt.supportedFirstFactors = [{ strategy: "email_code" }];

    await expect(startSignIn(clerk.signInAttempt, "a@example.com")).resolves.toEqual({
      type: "code_sent",
    });
  });

  it("does not ask for a password that Clerk does not offer", async () => {
    resetClerk();
    clerk.signInAttempt.supportedFirstFactors = [];

    await expect(startSignIn(clerk.signInAttempt, "a@example.com")).resolves.toEqual({
      type: "code_sent",
    });
  });

  it("says what to do when the address is refused, and never shows Clerk's own text", async () => {
    resetClerk();
    vi.mocked(clerk.signInAttempt.create).mockResolvedValue({
      error: {
        code: "api_response_error",
        message: "That address is not valid.",
        errors: [{ code: "form_param_format_invalid", meta: { paramName: "identifier" } }],
      },
    });

    await expect(startSignIn(clerk.signInAttempt, "nope")).resolves.toEqual({
      type: "failed",
      message: "That email address doesn’t look right. Check it and try again.",
      isInputWrong: true,
    });

    vi.mocked(clerk.signInAttempt.create).mockImplementation(() => rejected("other"));

    await expect(startSignIn(clerk.signInAttempt, "nope")).resolves.toEqual({
      type: "failed",
      message: "Couldn’t sign in. Try again.",
      isInputWrong: false,
    });
  });

  it("fails when the code can't be sent", async () => {
    resetClerk();
    vi.mocked(clerk.signInAttempt.emailCode.sendCode).mockImplementation(() =>
      rejected("too_many_requests", "Too many tries."),
    );

    await expect(startSignIn(clerk.signInAttempt, "a@example.com")).resolves.toEqual({
      type: "failed",
      message: "Too many attempts. Wait a moment, then try again.",
      isInputWrong: false,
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
      isInputWrong: true,
    });
    expect(clerk.signUpAttempt.password).not.toHaveBeenCalled();
  });

  it("says the account could not be made when the failure has no sentence of its own", async () => {
    resetClerk();
    vi.mocked(clerk.signUpAttempt.password).mockImplementation(() => rejected("other"));

    await expect(startSignUp(clerk.signUpAttempt, "a@example.com", longPassword)).resolves.toEqual({
      type: "failed",
      message: "Couldn’t create your account. Try again.",
      isInputWrong: false,
    });
  });

  it("fails when Clerk refuses the account or the code", async () => {
    resetClerk();
    vi.mocked(clerk.signUpAttempt.password).mockImplementation(() =>
      rejected("form_password_pwned", "That password has leaked."),
    );

    await expect(startSignUp(clerk.signUpAttempt, "a@example.com", longPassword)).resolves.toEqual({
      type: "failed",
      message: "That password has appeared in a data breach. Choose a different one.",
      isInputWrong: true,
    });

    resetClerk();
    vi.mocked(clerk.signUpAttempt.verifications.sendEmailCode).mockImplementation(() =>
      rejected("too_many_requests", "Too many tries."),
    );

    await expect(startSignUp(clerk.signUpAttempt, "a@example.com", longPassword)).resolves.toEqual({
      type: "failed",
      message: "Too many attempts. Wait a moment, then try again.",
      isInputWrong: false,
    });
  });
});

describe("signInWithPassword", () => {
  it("signs in once the password is right and the session is made active", async () => {
    resetClerk();

    await expect(signInWithPassword(clerk.signInAttempt, "short")).resolves.toEqual({
      type: "signed_in",
    });
    expect(clerk.signInAttempt.password).toHaveBeenCalledWith({ password: "short" });
    expect(clerk.signInAttempt.finalize).toHaveBeenCalledOnce();
  });

  // Pins that a wrong password stops before `finalize`, so no session starts on a failed check.
  it("fails on a wrong password without making a session active", async () => {
    resetClerk();
    vi.mocked(clerk.signInAttempt.password).mockImplementation(() =>
      rejected("form_password_incorrect"),
    );

    await expect(signInWithPassword(clerk.signInAttempt, "wrong")).resolves.toEqual({
      type: "failed",
      message: "That password isn’t right. Check it and try again.",
      isInputWrong: true,
    });
    expect(clerk.signInAttempt.finalize).not.toHaveBeenCalled();
  });

  it("says the sign-in failed when a failure has no sentence of its own", async () => {
    resetClerk();
    vi.mocked(clerk.signInAttempt.password).mockImplementationOnce(() => rejected("other"));
    vi.mocked(clerk.signInAttempt.finalize).mockImplementation(() => rejected("other"));
    const failure = {
      type: "failed",
      message: "Couldn’t sign in. Try again.",
      isInputWrong: false,
    };

    await expect(signInWithPassword(clerk.signInAttempt, "p")).resolves.toEqual(failure);
    await expect(signInWithPassword(clerk.signInAttempt, "p")).resolves.toEqual(failure);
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
      message: "That code isn’t right. Check it and try again.",
      isInputWrong: true,
    });
    await expect(finishSignUp(clerk.signUpAttempt, "000000")).resolves.toEqual({
      type: "failed",
      message: "That code isn’t right. Check it and try again.",
      isInputWrong: true,
    });
    expect(clerk.signInAttempt.finalize).not.toHaveBeenCalled();
    expect(clerk.signUpAttempt.finalize).not.toHaveBeenCalled();
  });

  it("fail when Clerk can't make the session active, in the words of the flow", async () => {
    resetClerk();
    vi.mocked(clerk.signInAttempt.finalize).mockImplementation(() => rejected("other"));
    vi.mocked(clerk.signUpAttempt.finalize).mockImplementation(() => rejected("other"));

    await expect(finishSignIn(clerk.signInAttempt, "424242")).resolves.toEqual({
      type: "failed",
      message: "Couldn’t sign in. Try again.",
      isInputWrong: false,
    });
    await expect(finishSignUp(clerk.signUpAttempt, "424242")).resolves.toEqual({
      type: "failed",
      message: "Couldn’t create your account. Try again.",
      isInputWrong: false,
    });
  });

  // Pins that a session which already exists counts as signed in. Without it the reader, who is
  // signed in, would be told the sign-in failed.
  it("treat a session that already exists as signed in", async () => {
    resetClerk();
    vi.mocked(clerk.signInAttempt.finalize).mockImplementation(() =>
      rejected("session_exists", "Already signed in."),
    );
    vi.mocked(clerk.signUpAttempt.finalize).mockImplementation(() =>
      rejected("session_exists", "Already signed in."),
    );

    await expect(finishSignIn(clerk.signInAttempt, "424242")).resolves.toEqual({
      type: "signed_in",
    });
    await expect(finishSignUp(clerk.signUpAttempt, "424242")).resolves.toEqual({
      type: "signed_in",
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
  const passwordStep: EmailStep = { type: "password", flow: "sign-up" };
  const ownPassword: EmailStep = { type: "password", flow: "sign-in" };
  const signInCode: EmailStep = { type: "code", flow: "sign-in" };
  const signUpCode: EmailStep = { type: "code", flow: "sign-up" };

  // Pins each step's way forward and, on a failure, that the step stays and shows our own message.
  // Without it a failed call could move the reader on, or leave them with no message.
  it.each([
    ["an address with an account", emailStep, "sign-in code", signInCode, null],
    ["an address with no account", emailStep, "no account", passwordStep, null],
    ["an address with only a password", emailStep, "password only", ownPassword, null],
    ["a failed address", emailStep, "email failed", emailStep, REFUSED],
    ["a good password", passwordStep, "ok", signUpCode, null],
    ["a refused password", passwordStep, "password failed", passwordStep, REFUSED],
    ["the account's own password", ownPassword, "ok", ownPassword, null],
    ["a wrong password", ownPassword, "password failed", ownPassword, REFUSED],
    ["a right sign-in code", signInCode, "ok", signInCode, null],
    ["a wrong sign-in code", signInCode, "code failed", signInCode, REFUSED],
    ["a right sign-up code", signUpCode, "ok", signUpCode, null],
    ["a wrong sign-up code", signUpCode, "code failed", signUpCode, REFUSED],
  ] as const)("moves on from %s as expected", async (_name, step, setup, expectedStep, error) => {
    resetClerk();
    if (setup === "no account") {
      vi.mocked(clerk.signInAttempt.create).mockImplementation(() =>
        rejected("form_identifier_not_found"),
      );
    } else if (setup === "password only") {
      clerk.signInAttempt.supportedFirstFactors = [{ strategy: "password" }];
    } else if (setup === "email failed") {
      vi.mocked(clerk.signInAttempt.create).mockImplementation(refuse);
    } else if (setup === "password failed") {
      vi.mocked(clerk.signInAttempt.password).mockImplementation(refuse);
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

  it.each([
    ["no address", emailStep, "Enter your email address."],
    ["no password", ownPassword, "Enter your password."],
    ["no code", signInCode, "Enter the 6-digit code."],
  ] as const)("asks for what is missing with %s, without calling Clerk", async (_n, step, text) => {
    resetClerk();

    await expect(
      submitStep(step, { email: "  ", password: "", code: " " }, attempts),
    ).resolves.toEqual({ step, error: { type: "failed", message: text, isInputWrong: true } });
    expect(clerk.signInAttempt.create).not.toHaveBeenCalled();
    expect(clerk.signInAttempt.password).not.toHaveBeenCalled();
    expect(clerk.signInAttempt.emailCode.verifyCode).not.toHaveBeenCalled();
  });
});

describe("sendNewCode", () => {
  const attempts = { signIn: clerk.signInAttempt, signUp: clerk.signUpAttempt };

  it.each([
    ["sign-in", clerk.signInAttempt.emailCode.sendCode],
    ["sign-up", clerk.signUpAttempt.verifications.sendEmailCode],
  ] as const)("emails a new code for a %s", async (flow, send) => {
    resetClerk();

    await expect(sendNewCode(flow, attempts)).resolves.toEqual({ type: "code_sent" });
    expect(send).toHaveBeenCalledOnce();
  });

  it("says a new code could not be sent", async () => {
    resetClerk();
    vi.mocked(clerk.signInAttempt.emailCode.sendCode).mockImplementation(() => rejected("other"));

    await expect(sendNewCode("sign-in", attempts)).resolves.toEqual({
      type: "failed",
      message: "Couldn’t send a new code. Try again.",
      isInputWrong: false,
    });
  });
});
