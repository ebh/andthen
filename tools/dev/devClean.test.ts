import { describe, expect, it } from "vitest";

import {
  deleteClerkTestUsers,
  isClerkTestUser,
  isLiveClerkKey,
  parseLsofCwd,
  readEnvValue,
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

const user = (id: string, ...emailAddresses: string[]): ClerkUserSummary => ({
  id,
  emailAddresses,
});

describe("Clerk test users", () => {
  it("marks a user with a +clerk_test address, in any case, on any of their addresses", () => {
    expect(isClerkTestUser(user("1", "a+clerk_test@example.com"))).toBe(true);
    expect(isClerkTestUser(user("2", "real@example.com", "b+CLERK_TEST@example.com"))).toBe(true);
    expect(isClerkTestUser(user("3", "clerk_test@example.com"))).toBe(false);
    expect(isClerkTestUser(user("4"))).toBe(false);
  });

  it("recognises a production key", () => {
    expect(isLiveClerkKey("sk_live_abc")).toBe(true);
    expect(isLiveClerkKey("sk_test_abc")).toBe(false);
  });

  // Pins that only test users go: a real user in the same instance must survive a clean.
  it("deletes only the test users and reports each", async () => {
    const removed: string[] = [];
    const lines: string[] = [];
    const clerk = {
      list: () =>
        Promise.resolve([
          user("a", "a+clerk_test@example.com"),
          user("b", "person@example.com"),
          user("c", "c+clerk_test@example.com"),
        ]),
      remove: (id: string) => {
        removed.push(id);

        return Promise.resolve();
      },
    };

    const ids = await deleteClerkTestUsers(clerk, (line) => lines.push(line));

    expect(ids).toEqual(["a", "c"]);
    expect(removed).toEqual(["a", "c"]);
    expect(lines).toEqual([
      "Deleted Clerk user a (a+clerk_test@example.com)",
      "Deleted Clerk user c (c+clerk_test@example.com)",
    ]);
  });
});
