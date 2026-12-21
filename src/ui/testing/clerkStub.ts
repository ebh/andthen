import { vi } from "vitest";

import type { SignInAttempt, SignUpAttempt } from "../../client/services/emailSignIn";

export interface FakeClerk {
  isLoaded: boolean;
  isSignedIn: boolean;
  userId: string | null;
  /** The primary email address of the signed-in user. */
  email: string | null;
  getToken: (options?: { skipCache?: boolean }) => Promise<string | null>;
  signOut: () => Promise<void>;
  /** What `useSignIn().signIn` hands the email form; every call succeeds until a test says not. */
  signInAttempt: SignInAttempt;
  /** What `useSignUp().signUp` hands the email form. */
  signUpAttempt: SignUpAttempt;
}

const ok = () => Promise.resolve({ error: null });

/** What a component test sets to decide what the mocked `@clerk/expo` hooks report. */
export const clerk: FakeClerk = {
  isLoaded: true,
  isSignedIn: false,
  userId: null,
  email: null,
  getToken: vi.fn<FakeClerk["getToken"]>(() => Promise.resolve(null)),
  signOut: vi.fn<FakeClerk["signOut"]>(() => Promise.resolve()),
  signInAttempt: {
    create: vi.fn<SignInAttempt["create"]>(ok),
    emailCode: {
      sendCode: vi.fn<SignInAttempt["emailCode"]["sendCode"]>(ok),
      verifyCode: vi.fn<SignInAttempt["emailCode"]["verifyCode"]>(ok),
    },
    finalize: vi.fn<SignInAttempt["finalize"]>(ok),
  },
  signUpAttempt: {
    password: vi.fn<SignUpAttempt["password"]>(ok),
    verifications: {
      sendEmailCode: vi.fn<SignUpAttempt["verifications"]["sendEmailCode"]>(ok),
      verifyEmailCode: vi.fn<SignUpAttempt["verifications"]["verifyEmailCode"]>(ok),
    },
    finalize: vi.fn<SignUpAttempt["finalize"]>(ok),
  },
};

/** Puts `clerk` back to a loaded page with nobody signed in. */
export function resetClerk(): void {
  clerk.isLoaded = true;
  clerk.isSignedIn = false;
  clerk.userId = null;
  clerk.email = null;
  vi.mocked(clerk.getToken).mockReset().mockResolvedValue(null);
  vi.mocked(clerk.signOut).mockReset().mockResolvedValue(undefined);
  for (const call of [
    clerk.signInAttempt.create,
    clerk.signInAttempt.emailCode.sendCode,
    clerk.signInAttempt.emailCode.verifyCode,
    clerk.signInAttempt.finalize,
    clerk.signUpAttempt.password,
    clerk.signUpAttempt.verifications.sendEmailCode,
    clerk.signUpAttempt.verifications.verifyEmailCode,
    clerk.signUpAttempt.finalize,
  ]) {
    vi.mocked(call).mockReset().mockImplementation(ok);
  }
}

/**
 * Stands in for `@clerk/expo` in component tests, which have no Clerk instance:
 * `vi.mock("@clerk/expo", async () => (await import("./clerkStub")).clerkModule)`.
 */
export const clerkModule = {
  useAuth: () => ({
    isLoaded: clerk.isLoaded,
    isSignedIn: clerk.isSignedIn,
    userId: clerk.userId,
    getToken: clerk.getToken,
    signOut: clerk.signOut,
  }),
  useUser: () => ({
    isLoaded: clerk.isLoaded,
    user: clerk.email === null ? null : { primaryEmailAddress: { emailAddress: clerk.email } },
  }),
  useSignIn: () => ({ signIn: clerk.signInAttempt }),
  useSignUp: () => ({ signUp: clerk.signUpAttempt }),
};
