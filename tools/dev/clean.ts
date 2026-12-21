#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { dirname, resolve } from "node:path";
import { createClerkClient } from "@clerk/backend";

import {
  CLERK_TEST_EMAIL_MARKER,
  CLERK_TEST_USER_MIN_AGE_MS,
  type ClerkUserSummary,
  deleteClerkTestUsers,
  isLiveClerkKey,
  parseLsofCwd,
  readEnvValue,
  staleProcesses,
  staleSimulators,
} from "./devClean.ts";
import {
  readSimulatorRegistry,
  simulatorRegistryPath,
  withoutSimulators,
  writeSimulatorRegistry,
} from "./simulatorRegistry.ts";

/**
 * `pnpm dev:clean`: removes what finished work left behind, and prints each thing it removes.
 *
 * - Processes whose folder was a worktree under `<repo>/.claude/worktrees/` that is gone.
 * - Simulators the registry ties to such a worktree.
 * - Clerk users with a `+clerk_test` address, when `.dev.vars` holds a development `CLERK_SECRET_KEY`.
 *
 * `pnpm dev:clean --dry-run` prints what it would stop and delete, and changes nothing. Nothing
 * whose worktree folder still exists is touched. The decisions are in `devClean.ts`.
 */

const repoRoot = dirname(
  resolve(
    execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
      encoding: "utf8",
    }).trim(),
  ),
);

const dryRun = process.argv.includes("--dry-run");

cleanProcesses();
cleanSimulators();
await cleanClerkUsers();

function cleanProcesses(): void {
  const output = execFileSync("lsof", ["-a", "-d", "cwd", "-F", "pcn", "-u", userInfo().username], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const leftovers = staleProcesses(parseLsofCwd(output), repoRoot, existsSync).filter(
    ({ pid }) => pid !== process.pid && pid !== process.ppid,
  );
  if (leftovers.length === 0) {
    console.log("No leftover processes.");
  }
  for (const { pid, command, cwd } of leftovers) {
    if (dryRun) {
      console.log(`Would stop ${command} (${pid.toString()}), started in ${cwd}`);
      continue;
    }
    try {
      process.kill(pid, "SIGTERM");
      console.log(`Stopped ${command} (${pid.toString()}), started in ${cwd}`);
    } catch (error) {
      console.log(`Could not stop ${command} (${pid.toString()}): ${String(error)}`);
    }
  }
}

function cleanSimulators(): void {
  const path = simulatorRegistryPath(homedir());
  const registry = readSimulatorRegistry(path);
  if (registry === null) {
    console.log("No simulator registry, so no simulators to clean.");

    return;
  }
  const leftovers = staleSimulators(registry, repoRoot, existsSync);
  if (leftovers.length === 0) {
    console.log("No leftover simulators.");
  }
  const deleted: string[] = [];
  for (const { udid, worktree } of leftovers) {
    if (dryRun) {
      console.log(`Would delete simulator ${udid}, made by ${worktree}`);
      continue;
    }
    try {
      execFileSync("xcrun", ["simctl", "delete", udid], { stdio: "pipe" });
      deleted.push(udid);
      console.log(`Deleted simulator ${udid}, made by ${worktree}`);
    } catch (error) {
      console.log(`Could not delete simulator ${udid}: ${String(error)}`);
    }
  }
  // Read again: a `pnpm dev:ios` in another worktree may have registered a simulator meanwhile.
  writeSimulatorRegistry(path, withoutSimulators(readSimulatorRegistry(path) ?? registry, deleted));
}

const PAGE_SIZE = 500;

type ClerkUsers = ReturnType<typeof createClerkClient>["users"];

/** Every user whose address matches the test marker, a page at a time. */
async function listUsers(users: ClerkUsers, offset: number): Promise<ClerkUserSummary[]> {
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

async function cleanClerkUsers(): Promise<void> {
  const secretKey = readClerkSecretKey();
  if (secretKey === null) {
    console.log(
      `Skipped Clerk ${CLERK_TEST_EMAIL_MARKER} users: CLERK_SECRET_KEY is not in .dev.vars.`,
    );

    return;
  }
  if (isLiveClerkKey(secretKey)) {
    console.log("Skipped Clerk users: the key in .dev.vars is a production key.");

    return;
  }
  const { users } = createClerkClient({ secretKey });
  console.log(
    `Clerk ${CLERK_TEST_EMAIL_MARKER} users made more than ${(CLERK_TEST_USER_MIN_AGE_MS / 60_000).toString()} minutes ago:`,
  );
  const deleted = await deleteClerkTestUsers(
    {
      list: () => listUsers(users, 0),
      remove: async (userId) => {
        await users.deleteUser(userId);
      },
    },
    { now: Date.now(), dryRun },
    console.log,
  );
  if (deleted.length === 0) {
    console.log("None.");
  }
}

function readClerkSecretKey(): string | null {
  try {
    return readEnvValue(readFileSync(".dev.vars", "utf8"), "CLERK_SECRET_KEY");
  } catch {
    return null;
  }
}
