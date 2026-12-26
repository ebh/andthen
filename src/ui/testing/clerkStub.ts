import { vi } from "vitest";

import type { ClerkClient, ClerkSession, SessionState } from "../../client/services/accountSession";
import type { EndableClerkClient } from "../../client/services/endSession";
import { setSessionSource } from "../../client/services/sessionToken";
import { createStore } from "../../client/services/store";
import type { SignInAttempt, SignUpAttempt } from "../../client/services/emailSignIn";

export interface FakeClerk {
  isLoaded: boolean;
  isSignedIn: boolean;
  userId: string | null;
  /** The primary email address of the signed-in user. */
  email: string | null;
  /** The providers the signed-in user signs in with, such as `apple`. */
  providers: readonly string[];
  getToken: (options?: { skipCache?: boolean }) => Promise<string | null>;
  signOut: (callback?: () => void) => Promise<void>;
  /** Asks the server to end the session, without letting go of it first. */
  removeSessions: () => Promise<void>;
  /** What `useSignIn().signIn` hands the email form; every call succeeds until a test says not. */
  signInAttempt: SignInAttempt & { supportedFirstFactors: readonly { strategy: string }[] };
  /** What `useSignUp().signUp` hands the email form. */
  signUpAttempt: SignUpAttempt;
  /** The ids of the client's current attempts, which `useClerk().client` reports. */
  attemptIds: { signIn: string | undefined; signUp: string | undefined };
}

/** What Clerk offers an account made in the app. */
const EMAIL_ACCOUNT_FACTORS = [{ strategy: "password" }, { strategy: "email_code" }];

const ok = () => Promise.resolve({ error: null });

/** What a component test sets to decide what the mocked `@clerk/expo` hooks report. */
export const clerk: FakeClerk = {
  isLoaded: true,
  attemptIds: { signIn: undefined, signUp: undefined },
  isSignedIn: false,
  userId: null,
  email: null,
  providers: [],
  getToken: vi.fn<FakeClerk["getToken"]>(() => Promise.resolve(null)),
  signOut: vi.fn<FakeClerk["signOut"]>(() => Promise.resolve()),
  removeSessions: vi.fn<FakeClerk["removeSessions"]>(() => Promise.resolve()),
  signInAttempt: {
    create: vi.fn<SignInAttempt["create"]>(ok),
    supportedFirstFactors: EMAIL_ACCOUNT_FACTORS,
    password: vi.fn<SignInAttempt["password"]>(ok),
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

/** The account session `inTheme` gives a page. Change it with `setSignedIn`. */
export const accountSession = createStore<SessionState>({ isLoaded: true, isSignedIn: false });

/** Signs someone in or out, or puts Clerk back to loading with undefined, and tells the page. */
export function setSignedIn(isSignedIn: boolean | undefined): void {
  clerk.isLoaded = isSignedIn !== undefined;
  clerk.isSignedIn = isSignedIn === true;
  accountSession.update(() => ({ isLoaded: clerk.isLoaded, isSignedIn }));
}

/** Signs someone in, and tells the page and the API client at once, as Clerk does. */
export function signInAs(userId: string): void {
  clerk.userId = userId;
  setSignedIn(true);
  setSessionSource({
    isLoaded: true,
    isSignedIn: true,
    getToken: () => Promise.resolve(`token_${userId}`),
  });
}

/** Ends the session for the page and the API client. */
export function signOut(): void {
  setSignedIn(false);
  setSessionSource({ isLoaded: true, isSignedIn: false, getToken: () => Promise.resolve(null) });
}

/** Puts `clerk` back to a loaded page with nobody signed in. */
export function resetClerk(): void {
  setSignedIn(false);
  clerk.userId = null;
  clerk.email = null;
  clerk.providers = [];
  clerk.attemptIds = { signIn: undefined, signUp: undefined };
  clerk.signInAttempt.supportedFirstFactors = EMAIL_ACCOUNT_FACTORS;
  vi.mocked(clerk.getToken).mockReset().mockResolvedValue(null);
  vi.mocked(clerk.signOut).mockReset().mockResolvedValue(undefined);
  vi.mocked(clerk.removeSessions).mockReset().mockResolvedValue(undefined);
  for (const call of [
    clerk.signInAttempt.create,
    clerk.signInAttempt.password,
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

function currentSession(): ClerkSession | null | undefined {
  if (!clerk.isLoaded) {
    return undefined;
  }

  return clerk.isSignedIn ? { status: "active", getToken: clerk.getToken } : null;
}

interface StubbedClerkClient extends ClerkClient, Pick<FakeClerk, "signOut"> {
  readonly loaded: boolean;
  readonly client: NonNullable<ClerkClient["client"]> & NonNullable<EndableClerkClient["client"]>;
  setActive: (options: { session: null }) => Promise<void>;
  readonly user: { id: string | null } | null;
}

const clerkClient: StubbedClerkClient = {
  get loaded() {
    return clerk.isLoaded;
  },
  get client() {
    return {
      signIn: { id: clerk.attemptIds.signIn },
      signUp: { id: clerk.attemptIds.signUp },
      sessions: clerk.isSignedIn ? [currentSession()] : [],
      signedInSessions: clerk.isSignedIn ? [currentSession()] : [],
      removeSessions: clerk.removeSessions,
      reload: () => Promise.resolve(),
    };
  },
  get session() {
    return currentSession();
  },
  get user() {
    return clerk.isSignedIn ? { id: clerk.userId } : null;
  },
  signOut: (callback) => clerk.signOut(callback),
  setActive() {
    setSignedIn(false);

    return Promise.resolve();
  },
  addListener(listener) {
    if (clerk.isLoaded) {
      listener({ session: currentSession() });
    }

    return accountSession.subscribe(() => {
      listener({ session: currentSession() });
    });
  },
};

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
  useClerk: () => clerkClient,
  useUser: () => ({
    isLoaded: clerk.isLoaded,
    user:
      clerk.email === null
        ? null
        : {
            primaryEmailAddress: { emailAddress: clerk.email },
            externalAccounts: clerk.providers.map((provider) => ({ provider })),
          },
  }),
  useSignIn: () => ({ signIn: clerk.signInAttempt }),
  useSignUp: () => ({ signUp: clerk.signUpAttempt }),
};
