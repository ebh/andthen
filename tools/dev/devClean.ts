import { posix } from "node:path";

import type { RegisteredSimulator, SimulatorRegistry } from "./simulatorRegistry.ts";

/**
 * The decisions behind `pnpm dev:clean`. Each takes what it needs as arguments, including how to
 * ask whether a folder exists, so tests can run it with fakes. The side effects are in `clean.ts`.
 */

/** A running process and the folder it was started in. */
export interface ProcessCwd {
  pid: number;
  command: string;
  cwd: string;
}

/**
 * The worktree folder, `<repoRoot>/.claude/worktrees/<name>`, that `path` is or lies inside, or
 * null for any other path. A sibling such as `worktrees-old` and a path with `..` are not inside.
 */
export function worktreeFolderOf(path: string, repoRoot: string): string | null {
  const root = posix.join(repoRoot, ".claude", "worktrees");
  const relative = posix.relative(root, posix.normalize(path));
  const name = relative.split("/")[0];
  if (
    relative === "" ||
    relative.startsWith("..") ||
    posix.isAbsolute(relative) ||
    name === undefined
  ) {
    return null;
  }

  return posix.join(root, name);
}

/**
 * The programs `pnpm dev` and the tools around it leave running. A shell or a system service whose
 * folder was deleted is not listed: it may be someone's terminal tab, and stopping it frees nothing.
 */
export const DEV_PROCESS_COMMANDS: readonly string[] = ["node", "pnpm", "workerd", "esbuild"];

/**
 * The dev processes whose folder was a worktree that no longer exists. A process outside the
 * worktrees folder, in a worktree that still exists, or of another program is never listed.
 */
export function staleProcesses(
  processes: ProcessCwd[],
  repoRoot: string,
  exists: (path: string) => boolean,
): ProcessCwd[] {
  return processes.filter(({ command, cwd }) => {
    if (!DEV_PROCESS_COMMANDS.includes(command)) {
      return false;
    }
    const worktree = worktreeFolderOf(cwd, repoRoot);

    return worktree !== null && !exists(worktree);
  });
}

/** The registered simulators whose worktree is under this repository's worktrees and is gone. */
export function staleSimulators(
  registry: SimulatorRegistry,
  repoRoot: string,
  exists: (path: string) => boolean,
): RegisteredSimulator[] {
  return registry.simulators.filter(({ worktree }) => {
    const folder = worktreeFolderOf(worktree, repoRoot);

    return folder !== null && !exists(folder);
  });
}

/**
 * Reads `lsof -a -d cwd -F pcn` output: one record per process, with `p` the process ID, `c` the
 * command and `n` the folder. A record missing any of the three is dropped.
 */
export function parseLsofCwd(output: string): ProcessCwd[] {
  const records: ProcessCwd[] = [];
  let pid: number | undefined;
  let command: string | undefined;
  for (const line of output.split("\n")) {
    const value = line.slice(1);
    if (line.startsWith("p")) {
      pid = Number.isInteger(Number(value)) ? Number(value) : undefined;
      command = undefined;
    } else if (line.startsWith("c")) {
      command = value;
    } else if (line.startsWith("n") && pid !== undefined && command !== undefined) {
      records.push({ pid, command, cwd: value });
    }
  }

  return records;
}

/** The value of `key` in the text of a `.dev.vars` file, or null when it has none. */
export function readEnvValue(text: string, key: string): string | null {
  for (const line of text.split("\n")) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (match?.[1] === key) {
      const value = (match[2] ?? "").replace(/^(["'])(.*)\1$/, "$2");

      return value === "" ? null : value;
    }
  }

  return null;
}

/** What Clerk's test mode calls an address that needs no real mailbox: `name+clerk_test@host`. */
export const CLERK_TEST_EMAIL_MARKER = "+clerk_test";

const CLERK_TEST_ADDRESS = /^[^@]+\+clerk_test@[^@]+$/i;

/**
 * A test user is only cleaned once it is older than this. A user made a moment ago may belong to a
 * flow that is running in another worktree right now.
 */
export const CLERK_TEST_USER_MIN_AGE_MS = 60 * 60 * 1000;

export interface ClerkUserSummary {
  id: string;
  emailAddresses: string[];
  /** When Clerk made the user, in milliseconds since the epoch. */
  createdAt: number;
}

/** A user whose every address is a test address. One real address keeps the user. */
export function isClerkTestUser(user: ClerkUserSummary): boolean {
  return (
    user.emailAddresses.length > 0 &&
    user.emailAddresses.every((email) => CLERK_TEST_ADDRESS.test(email))
  );
}

/** The test users that are old enough to clean. */
export function staleClerkTestUsers(users: ClerkUserSummary[], now: number): ClerkUserSummary[] {
  return users.filter(
    (user) => isClerkTestUser(user) && now - user.createdAt > CLERK_TEST_USER_MIN_AGE_MS,
  );
}

export const CLERK_TEST_KEY_PREFIX = "sk_test_";

/** Only a development instance's key may make or delete users, so a production key is never used. */
export function isTestClerkKey(secretKey: string): boolean {
  return secretKey.startsWith(CLERK_TEST_KEY_PREFIX);
}

export interface ClerkTestUsers {
  list: () => Promise<ClerkUserSummary[]>;
  remove: (userId: string) => Promise<void>;
}

/**
 * Deletes the stale test users the Clerk instance holds, and returns their IDs. With `dryRun` it
 * reports each as one it would delete, and deletes none.
 */
export async function deleteClerkTestUsers(
  clerk: ClerkTestUsers,
  options: { now: number; dryRun: boolean },
  report: (line: string) => void,
): Promise<string[]> {
  const doomed = staleClerkTestUsers(await clerk.list(), options.now);
  // Deleted one at a time: Clerk rate-limits writes, and a failure stops with the list so far.
  await doomed.reduce(async (previous, user) => {
    await previous;
    const names = `${user.id} (${user.emailAddresses.join(", ")})`;
    if (options.dryRun) {
      report(`Would delete Clerk user ${names}`);

      return;
    }
    await clerk.remove(user.id);
    report(`Deleted Clerk user ${names}`);
  }, Promise.resolve());

  return doomed.map(({ id }) => id);
}
