import { describe, expect, it } from "vitest";

import {
  CLERK_TEST_USER_MIN_AGE_MS,
  deleteClerkTestUsers,
  isClerkTestUser,
  isTestClerkKey,
  parseLsofCwd,
  readEnvValue,
  staleClerkTestUsers,
  staleProcesses,
  staleSimulators,
  worktreeFolderOf,
  type ClerkUserSummary,
} from "./devClean.ts";

const REPO = "/code/andthen";
const GONE = `${REPO}/.claude/worktrees/gone`;
const LIVE = `${REPO}/.claude/worktrees/live`;
const exists = (path: string): boolean => path === LIVE || path === REPO;

describe("worktreeFolderOf", () => {
  it.each([
    [GONE, GONE],
    [`${GONE}/src/app`, GONE],
    [`${GONE}/`, GONE],
  ])("finds the worktree that %s is in", (path, expected) => {
    expect(worktreeFolderOf(path, REPO)).toBe(expected);
  });

  // Pins what counts as "inside a worktree". Anything looser could make dev:clean stop a process
  // that belongs to the main checkout or to another project.
  it.each([
    ["the repository itself", REPO],
    ["the worktrees folder", `${REPO}/.claude/worktrees`],
    ["a folder beside it", `${REPO}/.claude/worktrees-old/gone`],
    ["another project", "/code/other/.claude/worktrees/gone"],
    ["a path that climbs out", `${REPO}/.claude/worktrees/../src`],
    ["the main checkout's source", `${REPO}/src`],
  ])("returns null for %s", (_name, path) => {
    expect(worktreeFolderOf(path, REPO)).toBeNull();
  });
});

describe("staleProcesses", () => {
  it("lists only dev processes in a worktree folder that is gone, never a shell", () => {
    const processes = [
      { pid: 1, command: "node", cwd: GONE },
      { pid: 2, command: "node", cwd: `${GONE}/src` },
      { pid: 3, command: "node", cwd: LIVE },
      { pid: 4, command: "node", cwd: REPO },
      { pid: 5, command: "zsh", cwd: "/tmp" },
      { pid: 6, command: "zsh", cwd: GONE },
      { pid: 7, command: "DTServiceHub", cwd: GONE },
      { pid: 8, command: "workerd", cwd: GONE },
    ];

    expect(staleProcesses(processes, REPO, exists).map(({ pid }) => pid)).toEqual([1, 2, 8]);
  });
});

describe("staleSimulators", () => {
  it("lists only registered simulators whose worktree is under the repository and gone", () => {
    const registry = {
      simulators: [
        { udid: "GONE", worktree: GONE },
        { udid: "LIVE", worktree: LIVE },
        { udid: "ELSEWHERE", worktree: "/code/other/.claude/worktrees/gone" },
        { udid: "MAIN", worktree: "/code/missing-main" },
      ],
    };

    expect(staleSimulators(registry, REPO, exists).map(({ udid }) => udid)).toEqual(["GONE"]);
  });
});

describe("parseLsofCwd", () => {
  it("reads process ID, command and folder from each record", () => {
    const output = ["p10", "cnode", "n/a/b", "p11", "czsh", "n/c d", ""].join("\n");

    expect(parseLsofCwd(output)).toEqual([
      { pid: 10, command: "node", cwd: "/a/b" },
      { pid: 11, command: "zsh", cwd: "/c d" },
    ]);
  });

  it("drops a record with no command or a bad process ID", () => {
    expect(parseLsofCwd(["p10", "n/a", "pxx", "cnode", "n/b"].join("\n"))).toEqual([]);
  });
});

describe("readEnvValue", () => {
  const text = [
    "# a comment",
    "AI_PROVIDER=fake",
    'CLERK_SECRET_KEY = "sk_test_abc"',
    "EMPTY=",
    "# CLERK_OTHER=hidden",
  ].join("\n");

  it("reads a value, with or without quotes and spaces", () => {
    expect(readEnvValue(text, "AI_PROVIDER")).toBe("fake");
    expect(readEnvValue(text, "CLERK_SECRET_KEY")).toBe("sk_test_abc");
  });

  it("returns null for a missing, empty or commented key", () => {
    expect(readEnvValue(text, "NOPE")).toBeNull();
    expect(readEnvValue(text, "EMPTY")).toBeNull();
    expect(readEnvValue(text, "CLERK_OTHER")).toBeNull();
  });
});

const NOW = 10_000_000_000;
const OLD = NOW - CLERK_TEST_USER_MIN_AGE_MS - 1;

const user = (id: string, createdAt: number, ...emailAddresses: string[]): ClerkUserSummary => ({
  id,
  emailAddresses,
  createdAt,
});

function fakeClerk() {
  const removed: string[] = [];
  const lines: string[] = [];
  const clerk = {
    list: () =>
      Promise.resolve([
        user("a", OLD, "a+clerk_test@example.com"),
        user("b", OLD, "person@example.com"),
        user("c", NOW, "c+clerk_test@example.com"),
        user("d", OLD, "d+clerk_test@example.com"),
      ]),
    remove: (id: string) => {
      removed.push(id);

      return Promise.resolve();
    },
  };

  return { clerk, removed, lines, report: (line: string) => lines.push(line) };
}

describe("Clerk test users", () => {
  // Pins what a test address is. A looser match would delete a real person, or a user who merely
  // has "clerk_test" somewhere in an address.
  it.each([
    ["a test address", ["a+clerk_test@example.com"], true],
    ["a test address in any case", ["A+CLERK_TEST@Example.com"], true],
    ["only test addresses", ["a+clerk_test@example.com", "b+clerk_test@example.com"], true],
    ["a test address beside a real one", ["a+clerk_test@example.com", "real@example.com"], false],
    ["a longer marker", ["x+clerk_testing@example.com"], false],
    ["the marker in the host", ["x@+clerk_test.example.com"], false],
    ["no marker", ["clerk_test@example.com"], false],
    ["no address", [], false],
  ])("treats a user with %s", (_name, emails, expected) => {
    expect(isClerkTestUser(user("u", OLD, ...emails))).toBe(expected);
  });

  // Pins the age rule: a user made in the last hour may belong to a flow running right now.
  it("keeps a test user until it is older than the minimum age", () => {
    const exactly = user("exact", NOW - CLERK_TEST_USER_MIN_AGE_MS, "a+clerk_test@example.com");
    const older = user("older", OLD, "b+clerk_test@example.com");
    const fresh = user("fresh", NOW - 1000, "c+clerk_test@example.com");

    expect(staleClerkTestUsers([exactly, older, fresh], NOW).map(({ id }) => id)).toEqual([
      "older",
    ]);
  });

  it.each([
    ["sk_test_abc", true],
    ["sk_live_abc", false],
    ["abc", false],
    ["", false],
  ])("accepts only a development key: %j is %s", (key, expected) => {
    expect(isTestClerkKey(key)).toBe(expected);
  });

  describe("deleteClerkTestUsers", () => {
    // Pins that only old test users go: a real user, and a test user made just now, survive.
    it("deletes only the old test users and reports each", async () => {
      const { clerk, removed, lines, report } = fakeClerk();

      const ids = await deleteClerkTestUsers(clerk, { now: NOW, dryRun: false }, report);

      expect(ids).toEqual(["a", "d"]);
      expect(removed).toEqual(["a", "d"]);
      expect(lines).toEqual([
        "Deleted Clerk user a (a+clerk_test@example.com)",
        "Deleted Clerk user d (d+clerk_test@example.com)",
      ]);
    });

    it("lists what it would delete in a dry run, and deletes none", async () => {
      const { clerk, removed, lines, report } = fakeClerk();

      const ids = await deleteClerkTestUsers(clerk, { now: NOW, dryRun: true }, report);

      expect(ids).toEqual(["a", "d"]);
      expect(removed).toEqual([]);
      expect(lines).toEqual([
        "Would delete Clerk user a (a+clerk_test@example.com)",
        "Would delete Clerk user d (d+clerk_test@example.com)",
      ]);
    });
  });
});
