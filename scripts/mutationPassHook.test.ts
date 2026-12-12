import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { writePassRecord, patchId } from "./mutationPassRecord.ts";
import type { Scope } from "./strykerScope.ts";
import { createTestRepo, type TestRepo } from "./testGitRepo.ts";
import {
  decide,
  evaluateStdin,
  findPrRaise,
  hookOutput,
  parseHookInput,
  type DecideInput,
  type Verdict,
} from "./mutationPassHook.ts";

describe("findPrRaise", () => {
  it.each([
    ["gh pr create --draft", ["gh", "pr", "create"]],
    ["cd x && gh pr create --draft", ["gh", "pr", "create"]],
    ["cd x; gh pr create", ["gh", "pr", "create"]],
    ["FOO=1 gh pr create", ["gh", "pr", "create"]],
    ["gh stack submit --auto", ["gh", "stack", "submit"]],
    ["(gh pr create)", ["gh", "pr", "create"]],
    ["pnpm test || gh pr create --draft", ["gh", "pr", "create"]],
    ["echo done | gh pr create --body-file -", ["gh", "pr", "create"]],
    ['gh pr create --body "a; b"', ["gh", "pr", "create"]],
    ["echo hi\ngh pr create", ["gh", "pr", "create"]],
    ["gh pr create --body-file - <<'EOF'\ntext\nEOF", ["gh", "pr", "create"]],
    ["cat <<EOF\ntext\nEOF\ngh pr create", ["gh", "pr", "create"]],
    ["/opt/homebrew/bin/gh pr create --draft", ["gh", "pr", "create"]],
    ["cat <<< hi\ngh pr create", ["gh", "pr", "create"]],
    ["cat <<<x && gh stack submit", ["gh", "stack", "submit"]],
  ])("finds the raise in %j", (command, words) => {
    expect(findPrRaise(command)).toEqual(words);
  });

  it.each([
    "gh pr view 1",
    "gh stack view",
    "git push",
    "gh",
    "FOO=1",
    "",
    "echo gh pr create",
    'echo "gh pr create"',
    "echo 'x; gh pr create'",
    "cat <<EOF\ngh pr create\nEOF",
    "cat <<-'EOF'\n\tgh stack submit\n\tEOF\nls",
    "gh pr create-comment",
    "ghx pr create",
    "gh pr create --help",
    "gh pr create -h",
    "gh stack submit --help",
    "/opt/homebrew/bin/gh pr create --help",
  ])("finds no raise in %j", (command) => {
    expect(findPrRaise(command)).toBeUndefined();
  });
});

describe("decide", () => {
  const files: Scope = { kind: "files", files: ["src/a.ts"] };
  const full: Scope = { kind: "full", reason: "config changed" };
  const base: DecideInput = {
    command: "gh pr create --draft",
    scope: files,
    record: "abc",
    currentId: "abc",
  };

  it("allows a command that raises no PR", () => {
    expect(decide({ ...base, command: "git push", record: undefined })).toEqual({ allow: true });
  });

  it("allows a raise with no source changes and no record", () => {
    expect(decide({ ...base, scope: { kind: "skip" }, record: undefined })).toEqual({
      allow: true,
    });
  });

  it("allows a full scope when the record matches the current changes", () => {
    expect(decide({ ...base, scope: full })).toEqual({ allow: true });
  });

  it("allows a files scope when the record matches the current changes", () => {
    expect(decide(base)).toEqual({ allow: true });
  });

  it.each([
    ["a stale record", files, "old"],
    ["a missing record", files, undefined],
    ["a full scope and a missing record", full, undefined],
  ])("denies %s", (_name, scope, record) => {
    const verdict = decide({ ...base, scope, record });

    expect(verdict.allow).toBe(false);
    expect(denyReason(verdict)).toContain("`pnpm stryker:changed`");
  });

  it("names the blocked raise in the reason", () => {
    const verdict = decide({
      ...base,
      command: "gh stack submit --auto",
      record: undefined,
    });

    expect(denyReason(verdict)).toContain("`gh stack submit`");
  });
});

describe("parseHookInput", () => {
  it("reads the command and directory, ignoring other keys", () => {
    const text = JSON.stringify({
      tool_input: { command: "ls", timeout: 5 },
      cwd: "/repo",
      x: 1,
    });

    expect(parseHookInput(text)).toEqual({ command: "ls", cwd: "/repo" });
  });

  it("reports no command when the tool input has none", () => {
    const text = JSON.stringify({ tool_input: {}, cwd: "/repo" });

    expect(parseHookInput(text)).toEqual({ command: undefined, cwd: "/repo" });
  });

  it.each(["", "not json", "{}", JSON.stringify({ tool_input: { command: 1 }, cwd: "/r" })])(
    "throws on %j",
    (text) => {
      expect(() => parseHookInput(text)).toThrow(/./);
    },
  );
});

const denyShape = z.object({
  hookSpecificOutput: z.object({
    hookEventName: z.string(),
    permissionDecision: z.string(),
    permissionDecisionReason: z.string(),
  }),
});

describe("hookOutput", () => {
  it("prints nothing for an allow", () => {
    expect(hookOutput({ allow: true })).toBeUndefined();
  });

  it("prints a PreToolUse deny with the reason", () => {
    const deny: Verdict = { allow: false, reason: "Blocked." };

    expect(denyShape.parse(JSON.parse(hookOutput(deny) ?? ""))).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: "Blocked.",
      },
    });
  });
});

function denyReason(verdict: Verdict): string {
  return verdict.allow ? "" : verdict.reason;
}

describe("evaluateStdin on a real repo", () => {
  const repos: TestRepo[] = [];

  afterEach(() => {
    for (const repo of repos.splice(0)) {
      repo.remove();
    }
  });

  function branchRepo(): TestRepo {
    const repo = createTestRepo();
    repos.push(repo);
    repo.git("update-ref", "refs/remotes/origin/main", repo.base);
    return repo;
  }

  it("allows a source change with a matching record", () => {
    const repo = branchRepo();
    commitSourceChange(repo);
    recordPass(repo);

    expect(raise(repo)).toEqual({ allow: true });
  });

  it("denies a source change with no record", () => {
    const repo = branchRepo();
    commitSourceChange(repo);

    expect(raise(repo).allow).toBe(false);
  });

  it("denies once another commit makes the record old", () => {
    const repo = branchRepo();
    commitSourceChange(repo);
    recordPass(repo);
    repo.write("src/shared/b.ts", "export const b = 1;\n");
    repo.commit("add b");

    expect(raise(repo).allow).toBe(false);
  });

  it("keeps an allow when an in-scope file is untracked", () => {
    const repo = branchRepo();
    commitSourceChange(repo);
    recordPass(repo);
    repo.write("src/shared/untracked.ts", "export const u = 1;\n");

    expect(raise(repo)).toEqual({ allow: true });
  });

  it("allows a docs-only branch with no record", () => {
    const repo = branchRepo();
    repo.write("docs/notes.md", "notes\n");
    repo.commit("docs");

    expect(raise(repo)).toEqual({ allow: true });
  });
});

function raise(repo: TestRepo): Verdict {
  return evaluateStdin(
    JSON.stringify({ tool_input: { command: "gh pr create --draft" }, cwd: repo.dir }),
  );
}

function recordPass(repo: TestRepo): void {
  writePassRecord(repo.dir, patchId(repo.dir, repo.base));
}

function commitSourceChange(repo: TestRepo): void {
  repo.write("src/shared/a.ts", "export const a = 2;\n");
  repo.commit("change a");
}
