import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";

import {
  evaluateStdin,
  hookOutput,
  isGuarded,
  parseHookInput,
  type Decision,
} from "./customUiComponentGuardHook.ts";
import { createTestRepo, type TestRepo } from "./testGitRepo.ts";

const repos: TestRepo[] = [];

afterEach(() => {
  for (const repo of repos.splice(0)) {
    repo.remove();
  }
});

function repoWithComponent(): TestRepo {
  const repo = createTestRepo();
  repos.push(repo);
  repo.write("src/ui/ui-components/custom/Existing.tsx", "export const a = 1;\n");
  repo.write("src/ui/ui-components/custom/allowed.json", "{}\n");
  repo.write("tools/verify/customUiComponentGuard.ts", "\n");
  repo.commit("components");

  return repo;
}

function stdin(
  repo: TestRepo,
  filePath: string,
  extra: Record<string, unknown> = {},
  toolName = "Write",
): string {
  return JSON.stringify({
    tool_name: toolName,
    tool_input: { file_path: filePath },
    cwd: repo.dir,
    ...extra,
  });
}

function bash(repo: TestRepo, command: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: repo.dir, ...extra });
}

describe("evaluateStdin", () => {
  it("asks about a new file in the folder", () => {
    const repo = repoWithComponent();

    expect(
      evaluateStdin(stdin(repo, `${repo.dir}/src/ui/ui-components/custom/New.tsx`))?.kind,
    ).toBe("ask");
  });

  it("asks about a new file in a subfolder of the folder", () => {
    const repo = repoWithComponent();

    expect(
      evaluateStdin(stdin(repo, `${repo.dir}/src/ui/ui-components/custom/deep/New.tsx`))?.kind,
    ).toBe("ask");
  });

  it("lets an existing component be edited", () => {
    const repo = repoWithComponent();
    const text = stdin(repo, `${repo.dir}/src/ui/ui-components/custom/Existing.tsx`, {}, "Edit");

    expect(evaluateStdin(text)).toBeUndefined();
  });

  it.each([
    "src/ui/ui-components/custom/allowed.json",
    "src/ui/ui-components/custom/allowed.test.ts",
    ".claude/settings.json",
    "tools/verify/customUiComponentGuard.ts",
    "tools/verify/customUiComponentGuard.test.ts",
    "tools/verify/customUiComponentGuardHook.ts",
    "tools/verify/customUiComponentGuardHook.test.ts",
  ])("asks about %s even when it exists", (path) => {
    const repo = repoWithComponent();
    repo.write(path, "{}\n");

    expect(evaluateStdin(stdin(repo, `${repo.dir}/${path}`, {}, "Edit"))?.kind).toBe("ask");
  });

  it("ignores a test file beside a component", () => {
    const repo = repoWithComponent();

    expect(
      evaluateStdin(stdin(repo, `${repo.dir}/src/ui/ui-components/custom/Existing.test.tsx`)),
    ).toBeUndefined();
  });

  it.each([
    "src/UI/UI-Components/Custom/New.tsx",
    "src/ui/ui-components/CUSTOM/allowed.json",
    "TOOLS/Verify/customuicomponentguard.ts",
  ])("asks about %s whatever its letter case", (path) => {
    const repo = repoWithComponent();

    expect(evaluateStdin(stdin(repo, `${repo.dir}/${path}`))?.kind).toBe("ask");
  });

  it("asks about a file in another checkout than the session's", () => {
    const session = repoWithComponent();
    const other = repoWithComponent();
    mkdirSync(join(other.dir, "src/ui/ui-components/custom/deeper"), { recursive: true });

    expect(
      evaluateStdin(stdin(session, `${other.dir}/src/ui/ui-components/custom/deeper/New.tsx`))
        ?.kind,
    ).toBe("ask");
  });

  it("asks about a file in a worktree of the session's repo", () => {
    const repo = repoWithComponent();
    repo.git("worktree", "add", "-b", "other", join(repo.dir, ".claude/worktrees/other"));

    expect(
      evaluateStdin(
        stdin(repo, `${repo.dir}/.claude/worktrees/other/src/ui/ui-components/custom/New.tsx`),
      )?.kind,
    ).toBe("ask");
  });

  it("denies a sub-agent and tells it to report to its parent", () => {
    const repo = repoWithComponent();
    const decision = evaluateStdin(
      stdin(repo, `${repo.dir}/src/ui/ui-components/custom/New.tsx`, { agent_id: "agent-1" }),
    );

    expect(decision?.kind).toBe("deny");
    expect(decision?.reason).toContain("A sub-agent cannot ask the owner");
  });

  it("does not tell the main session to report to a parent", () => {
    const repo = repoWithComponent();
    const decision = evaluateStdin(stdin(repo, `${repo.dir}/src/ui/ui-components/custom/New.tsx`));

    expect(decision?.reason).not.toContain("sub-agent");
  });

  it("resolves a relative path against the repo root", () => {
    const repo = repoWithComponent();

    expect(evaluateStdin(stdin(repo, "src/ui/ui-components/custom/New.tsx"))?.kind).toBe("ask");
  });

  it.each(["src/ui/Other.tsx", "src/ui/ui-components/custom-extra/New.tsx", "docs/design.md"])(
    "ignores %s",
    (path) => {
      const repo = repoWithComponent();

      expect(evaluateStdin(stdin(repo, `${repo.dir}/${path}`))).toBeUndefined();
    },
  );

  it("ignores a file outside the repo", () => {
    const repo = repoWithComponent();

    expect(
      evaluateStdin(stdin(repo, "/somewhere/else/ui-components/custom/New.tsx")),
    ).toBeUndefined();
  });

  it.each([
    "cp A.tsx src/ui/ui-components/custom/",
    "mv a src/ui/ui-components/custom/b",
    "rm src/ui/ui-components/custom/Existing.tsx",
    "rmdir src/ui/ui-components/custom/deep",
    "echo x | tee src/ui/ui-components/custom/x",
    "touch src/ui/ui-components/custom/x",
    "install a src/ui/ui-components/custom/x",
    "ln -s a src/ui/ui-components/custom/x",
    "rsync -a a/ src/ui/ui-components/custom/",
    "dd of=src/ui/ui-components/custom/x",
    "truncate -s 0 src/ui/ui-components/custom/x",
    "mkdir src/ui/ui-components/custom/deep",
    "chmod +x src/ui/ui-components/custom/x",
    "echo x > src/ui/ui-components/custom/x",
    "echo x >> src/ui/ui-components/custom/x",
    "echo x >| src/ui/ui-components/custom/x",
    "echo x 2> src/ui/ui-components/custom/x",
    "ls src/ui/ui-components/custom > list.txt",
    "sed -i s/a/b/ src/ui/UI-Components/Custom/x",
    "sed -i.bak s/a/b/ src/ui/ui-components/custom/x",
    "sed --in-place s/a/b/ src/ui/ui-components/custom/x",
    "perl -pi -e s/a/b/ src/ui/ui-components/custom/x",
    "perl -i.bak x src/ui/ui-components/custom/x",
    "node -e 'fs.rmSync(1)' src/ui/ui-components/custom",
    "node --eval x src/ui/ui-components/custom",
    "node -p x src/ui/ui-components/custom",
    "python -c x src/ui/ui-components/custom",
    "python3 -c x src/ui/ui-components/custom",
    "perl -e x src/ui/ui-components/custom",
    "ruby -e x src/ui/ui-components/custom",
    "bash -c 'x' src/ui/ui-components/custom",
    "sh -c x src/ui/ui-components/custom",
    "zsh -lc x src/ui/ui-components/custom",
    "git checkout -- src/ui/ui-components/custom",
    "git restore src/ui/ui-components/custom",
    "git apply src/ui/ui-components/custom.patch",
    "git am src/ui/ui-components/custom.patch",
    "git rebase origin/main src/ui/ui-components/custom",
    "git reset --hard src/ui/ui-components/custom",
    "git clean -fd src/ui/ui-components/custom",
    "git rm src/ui/ui-components/custom/Existing.tsx",
    "git mv src/ui/ui-components/custom/Existing.tsx x.tsx",
    "git commit -m x src/ui/ui-components/custom",
    "git merge src/ui/ui-components/custom",
    "git cherry-pick src/ui/ui-components/custom",
    "git revert src/ui/ui-components/custom",
    "git stash push src/ui/ui-components/custom",
    "git switch src/ui/ui-components/custom",
    "git -C . -c core.x=1 checkout src/ui/ui-components/custom",
    "find src/ui/ui-components/custom -delete",
    "FOO=1 sudo -E rm src/ui/ui-components/custom/x",
    "env command /bin/rm src/ui/ui-components/custom/x",
    "ls src/ui/ui-components/custom && rm x",
    "ls src/ui/ui-components/custom; cp a b",
    "ls src/ui/ui-components/custom | xargs rm",
    "for f in src/ui/ui-components/custom/*; do rm $f; done",
    "cat src/ui/ui-components/custom/x\nrm y",
    'eval "ls src/ui/ui-components/custom"',
    "ls $(echo src/ui/ui-components/custom)",
    "ls `echo src/ui/ui-components/custom`",
    "$CMD src/ui/ui-components/custom",
    "source src/ui/ui-components/custom/x",
  ])("asks about the Bash command %s", (command) => {
    const repo = repoWithComponent();

    expect(evaluateStdin(bash(repo, command))?.kind).toBe("ask");
  });

  it.each([
    "ls src/ui/ui-components/custom",
    "ls -la src/ui/UI-Components/Custom",
    "grep -rn foo src/ui/ui-components/custom",
    "rg foo src/ui/ui-components/custom",
    "cat src/ui/ui-components/custom/allowed.json",
    "wc -l src/ui/ui-components/custom/*.tsx",
    "git diff origin/main -- src/ui/ui-components/custom",
    "git log --oneline -- src/ui/ui-components/custom",
    "git show HEAD:src/ui/ui-components/custom/allowed.json",
    "git -C . diff src/ui/ui-components/custom",
    "git status -- src/ui/ui-components/custom",
    "pnpm test src/ui/ui-components/custom",
    "pnpm exec vitest run src/ui/ui-components/custom",
    "npm exec vitest src/ui/ui-components/custom",
    "pnpm dlx x src/ui/ui-components/custom",
    "node scripts/customUiComponentGuard.ts",
    "node --experimental-strip-types scripts/customUiComponentGuard.ts",
    "sed -n 1,5p src/ui/ui-components/custom/allowed.json",
    "find src/ui/ui-components/custom -name '*.tsx'",
    "rg foo src/ui/ui-components/custom 2>&1",
    "rg foo src/ui/ui-components/custom 2>/dev/null",
    "rg foo src/ui/ui-components/custom &>/dev/null",
    "FOO=1 ls src/ui/ui-components/custom",
    "(ls src/ui/ui-components/custom)",
    "ls src/ui/ui-components/custom &&",
    "git",
    "git -C",
  ])("lets the read-only Bash command %s through", (command) => {
    const repo = repoWithComponent();

    expect(evaluateStdin(bash(repo, command))).toBeUndefined();
  });

  it("asks about a write to the folder whatever the letter case of its path", () => {
    const repo = repoWithComponent();

    expect(evaluateStdin(bash(repo, "cp a SRC/UI/UI-COMPONENTS/CUSTOM/x"))?.kind).toBe("ask");
  });

  it("lets a sub-agent's read-only Bash command through", () => {
    const repo = repoWithComponent();

    expect(
      evaluateStdin(bash(repo, "ls src/ui/ui-components/custom", { agent_id: "a" })),
    ).toBeUndefined();
  });

  it("denies a sub-agent's writing Bash command with the sub-agent wording", () => {
    const repo = repoWithComponent();
    const decision = evaluateStdin(
      bash(repo, "echo x > src/ui/ui-components/custom/x", { agent_id: "a" }),
    );

    expect(decision?.kind).toBe("deny");
    expect(decision?.reason).toContain("A sub-agent cannot ask the owner");
  });

  it("lets a writing Bash command that mentions no guarded path through", () => {
    const repo = repoWithComponent();

    expect(evaluateStdin(bash(repo, "rm -rf dist"))).toBeUndefined();
  });

  it("lets a Bash command that does not mention the guard through", () => {
    const repo = repoWithComponent();
    const text = JSON.stringify({
      tool_name: "Bash",
      tool_input: { command: "ls" },
      cwd: repo.dir,
    });

    expect(evaluateStdin(text)).toBeUndefined();
  });

  it("ignores other tools", () => {
    const repo = repoWithComponent();
    const text = stdin(repo, `${repo.dir}/src/ui/ui-components/custom/New.tsx`, {}, "Read");

    expect(evaluateStdin(text)).toBeUndefined();
  });

  it("throws on a Write with no file_path", () => {
    const repo = repoWithComponent();

    expect(() => evaluateStdin(JSON.stringify({ tool_name: "Write", cwd: repo.dir }))).toThrow(
      "no file_path",
    );
  });

  it("throws on malformed stdin", () => {
    expect(() => evaluateStdin("not json")).toThrow("JSON");
    expect(() => evaluateStdin("{}")).toThrow("tool_name");
  });
});

describe("parseHookInput", () => {
  it("marks a call with an agent_id as a sub-agent's", () => {
    const input = parseHookInput(
      JSON.stringify({
        tool_name: "Edit",
        agent_id: "a",
        cwd: "/x",
        tool_input: { file_path: "f" },
      }),
    );

    expect(input).toEqual({
      toolName: "Edit",
      filePath: "f",
      command: undefined,
      cwd: "/x",
      isSubAgent: true,
    });
  });
});

describe("isGuarded", () => {
  it("guards only a missing file in the folder", () => {
    expect(isGuarded("src/ui/ui-components/custom/A.tsx", false)).toBe(true);
    expect(isGuarded("src/ui/ui-components/custom/A.tsx", true)).toBe(false);
  });

  it("does not guard a test file beside a component, but guards allowed.test.ts", () => {
    expect(isGuarded("src/ui/ui-components/custom/A.test.tsx", false)).toBe(false);
    expect(isGuarded("src/ui/ui-components/custom/allowed.test.ts", true)).toBe(true);
  });
});

describe("hookOutput", () => {
  const outputSchema = z.object({
    hookSpecificOutput: z.object({
      hookEventName: z.literal("PreToolUse"),
      permissionDecision: z.enum(["ask", "deny"]),
      permissionDecisionReason: z.string(),
    }),
  });

  it("prints nothing without a decision", () => {
    expect(hookOutput(undefined)).toBeUndefined();
  });

  it.each<Decision["kind"]>(["ask", "deny"])("prints one JSON line for %s", (kind) => {
    const output = hookOutput({ kind, reason: "why" });
    const parsed = outputSchema.parse(JSON.parse(output ?? ""));

    expect(output).not.toContain("\n");
    expect(parsed.hookSpecificOutput.permissionDecision).toBe(kind);
    expect(parsed.hookSpecificOutput.permissionDecisionReason).toBe("why");
  });
});
