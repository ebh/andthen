import { readFileSync } from "node:fs";

import { createClerkClient } from "@clerk/backend";

import { CLERK_TEST_EMAIL_MARKER, type ClerkUserSummary, readEnvValue } from "./devClean.ts";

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
