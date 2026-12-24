import { blamesInput, clerkFailureCodes, clerkFailureMessage } from "../logic/clerkFailureMessage";

/** The Clerk instance sets this minimum; the form checks it first to spare a round trip. */
export const MIN_PASSWORD_LENGTH = 15;

/** The length of an emailed code. */
export const CODE_LENGTH = 6;

const SIGN_IN_FALLBACK = "Couldn’t sign in. Try again.";
const SIGN_UP_FALLBACK = "Couldn’t create your account. Try again.";

export interface EmailSignInFailure {
  type: "failed";
  message: string;
  /** Whether what the reader typed is at fault, rather than the service or the connection. */
  isInputWrong: boolean;
}

export type SignInStart =
  | { type: "code_sent" }
  | { type: "no_account" }
  | { type: "needs_password" }
  | EmailSignInFailure;

export type SignUpStart = { type: "code_sent" } | EmailSignInFailure;

export type SignInResult = { type: "signed_in" } | EmailSignInFailure;

/** Clerk's future API returns a failure as a value; it does not throw. */
export interface ClerkFailure {
  code: string;
  message: string;
  longMessage?: string | undefined;
  errors?:
    | readonly { code: string; meta?: { paramName?: string | undefined } | undefined }[]
    | undefined;
}

type ClerkCall = Promise<{ error: ClerkFailure | null }>;

export interface SignInAttempt {
  create: (params: { identifier: string }) => ClerkCall;
  /** The ways Clerk lets the address given to `create` sign in. */
  readonly supportedFirstFactors: readonly { strategy: string }[];
  password: (params: { password: string }) => ClerkCall;
  emailCode: {
    sendCode: () => ClerkCall;
    verifyCode: (params: { code: string }) => ClerkCall;
  };
  finalize: () => ClerkCall;
}

export interface SignUpAttempt {
  password: (params: { emailAddress: string; password: string }) => ClerkCall;
  verifications: {
    sendEmailCode: () => ClerkCall;
    verifyEmailCode: (params: { code: string }) => ClerkCall;
  };
  finalize: () => ClerkCall;
}

export async function startSignIn(signIn: SignInAttempt, email: string): Promise<SignInStart> {
  const created = await signIn.create({ identifier: email });
  if (created.error !== null && hasCode(created.error, "form_identifier_not_found")) {
    return { type: "no_account" };
  }
  if (created.error !== null) {
    return failed(created.error, SIGN_IN_FALLBACK);
  }

  if (isPasswordOnly(signIn)) {
    return { type: "needs_password" };
  }

  const sent = await signIn.emailCode.sendCode();
  if (sent.error !== null) {
    return failed(sent.error, SIGN_IN_FALLBACK);
  }

  return { type: "code_sent" };
}

// Clerk's "App review account" setting makes an account password-only, so a store reviewer needs no
// inbox. Other accounts offer a password too, but always beside a code. Clerk reports success when
// asked to email a password-only account a code, and sends none, so this is checked first.
function isPasswordOnly(signIn: SignInAttempt): boolean {
  const strategies = new Set(signIn.supportedFirstFactors.map((factor) => factor.strategy));

  return strategies.has("password") && !strategies.has("email_code");
}

export async function startSignUp(
  signUp: SignUpAttempt,
  email: string,
  password: string,
): Promise<SignUpStart> {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return wrongInput(`The password needs at least ${MIN_PASSWORD_LENGTH.toString()} characters.`);
  }

  const created = await signUp.password({ emailAddress: email, password });
  if (created.error !== null) {
    return failed(created.error, SIGN_UP_FALLBACK);
  }

  const sent = await signUp.verifications.sendEmailCode();
  if (sent.error !== null) {
    return failed(sent.error, SIGN_UP_FALLBACK);
  }

  return { type: "code_sent" };
}

export async function signInWithPassword(
  signIn: SignInAttempt,
  password: string,
): Promise<SignInResult> {
  const checked = await signIn.password({ password });
  if (checked.error !== null) {
    return failed(checked.error, SIGN_IN_FALLBACK);
  }

  return activate(signIn, SIGN_IN_FALLBACK);
}

export async function finishSignIn(signIn: SignInAttempt, code: string): Promise<SignInResult> {
  const verified = await signIn.emailCode.verifyCode({ code });
  if (verified.error !== null) {
    return failed(verified.error, SIGN_IN_FALLBACK);
  }

  return activate(signIn, SIGN_IN_FALLBACK);
}

export async function finishSignUp(signUp: SignUpAttempt, code: string): Promise<SignInResult> {
  const verified = await signUp.verifications.verifyEmailCode({ code });
  if (verified.error !== null) {
    return failed(verified.error, SIGN_UP_FALLBACK);
  }

  return activate(signUp, SIGN_UP_FALLBACK);
}

// A session that already exists is the outcome the reader wanted, so it is not a failure.
async function activate(
  attempt: { finalize: () => ClerkCall },
  fallback: string,
): Promise<SignInResult> {
  const finalized = await attempt.finalize();
  if (finalized.error === null || hasCode(finalized.error, "session_exists")) {
    return { type: "signed_in" };
  }

  return failed(finalized.error, fallback);
}

/** Emails a new code for the sign-in or sign-up that is waiting for one. */
export async function sendNewCode(
  flow: CodeFlow,
  { signIn, signUp }: EmailAttempts,
): Promise<{ type: "code_sent" } | EmailSignInFailure> {
  const sent =
    flow === "sign-in"
      ? await signIn.emailCode.sendCode()
      : await signUp.verifications.sendEmailCode();

  return sent.error === null
    ? { type: "code_sent" }
    : failed(sent.error, "Couldn’t send a new code. Try again.");
}

function failed(error: ClerkFailure, fallback: string): EmailSignInFailure {
  return {
    type: "failed",
    message: clerkFailureMessage(error, fallback),
    isInputWrong: blamesInput(error),
  };
}

function wrongInput(message: string): EmailSignInFailure {
  return { type: "failed", message, isInputWrong: true };
}

function hasCode(error: ClerkFailure, code: string): boolean {
  return clerkFailureCodes(error).includes(code);
}

export type CodeFlow = "sign-in" | "sign-up";

export type EmailStep =
  | { type: "email" }
  | { type: "password"; flow: CodeFlow }
  | { type: "code"; flow: CodeFlow };

export interface EmailFields {
  email: string;
  password: string;
  code: string;
}

export interface EmailAttempts {
  signIn: SignInAttempt;
  signUp: SignUpAttempt;
}

export interface StepOutcome {
  /** The step to show next: the same one when the call failed. */
  step: EmailStep;
  error: EmailSignInFailure | null;
}

const STEP_AFTER_EMAIL = {
  no_account: { type: "password", flow: "sign-up" },
  needs_password: { type: "password", flow: "sign-in" },
  code_sent: { type: "code", flow: "sign-in" },
} as const;

/** Makes the Clerk call that `step` asks for and says which step follows and what to tell the reader. */
export async function submitStep(
  step: EmailStep,
  fields: EmailFields,
  clerk: EmailAttempts,
): Promise<StepOutcome> {
  const email = fields.email.trim();
  const code = fields.code.trim();

  if (step.type === "email") {
    if (email === "") {
      return { step, error: wrongInput("Enter your email address.") };
    }

    const started = await startSignIn(clerk.signIn, email);
    if (started.type === "failed") {
      return { step, error: started };
    }

    return { step: STEP_AFTER_EMAIL[started.type], error: null };
  }

  if (step.type === "password" && step.flow === "sign-in") {
    if (fields.password === "") {
      return { step, error: wrongInput("Enter your password.") };
    }

    const finished = await signInWithPassword(clerk.signIn, fields.password);

    return { step, error: finished.type === "failed" ? finished : null };
  }

  if (step.type === "password") {
    const started = await startSignUp(clerk.signUp, email, fields.password);

    return started.type === "failed"
      ? { step, error: started }
      : { step: { type: "code", flow: "sign-up" }, error: null };
  }

  if (code === "") {
    return { step, error: wrongInput(`Enter the ${CODE_LENGTH.toString()}-digit code.`) };
  }

  const finished =
    step.flow === "sign-in"
      ? await finishSignIn(clerk.signIn, code)
      : await finishSignUp(clerk.signUp, code);

  return { step, error: finished.type === "failed" ? finished : null };
}
