import { readFileSync } from "node:fs";

import { createClerkClient } from "@clerk/backend";
import { z } from "zod";

import {
  CLERK_TEST_EMAIL_MARKER,
  CLERK_TEST_KEY_PREFIX,
  type ClerkUserSummary,
  isClerkTestUser,
  isTestClerkKey,
  readEnvValue,
} from "./devClean.ts";

const PAGE_SIZE = 500;

export type ClerkUsers = ReturnType<typeof createClerkClient>["users"];

/** Every user whose address matches the test marker, a page at a time. */
export async function listUsers(users: ClerkUsers, offset: number): Promise<ClerkUserSummary[]> {
  const { data } = await users.getUserList({
    query: CLERK_TEST_EMAIL_MARKER,
    limit: PAGE_SIZE,
    offset,
  });
  const page = data.map(({ id, emailAddresses, createdAt }) => ({
    id,
    emailAddresses: emailAddresses.map(({ emailAddress }) => emailAddress),
    createdAt,
  }));

  return data.length < PAGE_SIZE
    ? page
    : [...page, ...(await listUsers(users, offset + PAGE_SIZE))];
}

/** `CLERK_SECRET_KEY` from `.dev.vars` in the current folder, or null when the file or the key is missing. */
export function readClerkSecretKey(): string | null {
  try {
    return readEnvValue(readFileSync(".dev.vars", "utf8"), "CLERK_SECRET_KEY");
  } catch {
    return null;
  }
}

/** The key, once it is a development instance's: anything else, a production key included, is refused. */
export function requireTestKey(secretKey: string | null): string {
  if (secretKey === null) {
    throw new Error("CLERK_SECRET_KEY is not in .dev.vars. See .dev.vars.example.");
  }
  if (!isTestClerkKey(secretKey)) {
    throw new Error(
      `CLERK_SECRET_KEY must be the development instance's ${CLERK_TEST_KEY_PREFIX} key.`,
    );
  }

  return secretKey;
}

/** A test address no mailbox needs: Clerk's test mode accepts `+clerk_test` and the code 424242. */
export function testUserEmail(tag: string): string {
  return `${tag}${CLERK_TEST_EMAIL_MARKER}@example.com`;
}

/** What a per-run test user needs of Clerk. `clerkTestUserApi` is the real one. */
export interface TestUserApi {
  /** Makes a user with this address and no password, and returns its ID. */
  create: (email: string) => Promise<string>;
  remove: (userId: string) => Promise<void>;
  exists: (userId: string) => Promise<boolean>;
}

export function clerkTestUserApi(secretKey: string): TestUserApi {
  const { users } = createClerkClient({ secretKey: requireTestKey(secretKey) });

  return {
    create: async (email) =>
      (await users.createUser({ emailAddress: [email], skipPasswordRequirement: true })).id,
    remove: async (userId) => {
      await users.deleteUser(userId);
    },
    exists: async (userId) => {
      try {
        await users.getUser(userId);

        return true;
      } catch (error) {
        if (isNotFound(error)) {
          return false;
        }
        throw error;
      }
    },
  };
}

const notFoundSchema = z.object({ status: z.literal(404) });

/** Clerk answers a user that does not exist with a 404 `ClerkAPIResponseError`. */
export function isNotFound(error: unknown): boolean {
  return notFoundSchema.safeParse(error).success;
}

export interface TestUserRun<T> {
  result: T;
  /** Whether Clerk no longer lists the user, checked after the delete. */
  removed: boolean;
}

/**
 * Makes a user with `email`, runs `use` with it, and deletes the user afterwards, also when `use`
 * throws. Refuses an address that is not a test address, so a real user can never be made.
 */
export async function withTestUser<T>(
  api: TestUserApi,
  email: string,
  use: (user: { id: string; email: string }) => Promise<T>,
): Promise<TestUserRun<T>> {
  if (!isClerkTestUser({ id: "", emailAddresses: [email], createdAt: 0 })) {
    throw new Error(`${email} is not a ${CLERK_TEST_EMAIL_MARKER} address.`);
  }
  const id = await api.create(email);
  const outcome = await use({ id, email }).then(
    (result) => ({ ok: true as const, result }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  const removal = await api.remove(id).then(
    () => null,
    (error: unknown) => ({ error }),
  );
  if (!outcome.ok) {
    throw asError(
      outcome.error,
      removal === null
        ? undefined
        : `The test user ${id} was not deleted: ${describe(removal.error)}`,
    );
  }
  if (removal !== null) {
    throw asError(removal.error);
  }

  return { result: outcome.result, removed: !(await api.exists(id)) };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `error` as an `Error`, with `note` added to its message and `error` kept as the `cause`. */
function asError(error: unknown, note?: string): Error {
  if (note === undefined) {
    return error instanceof Error ? error : new Error(String(error));
  }

  return new Error(`${describe(error)} (${note})`, { cause: error });
}
