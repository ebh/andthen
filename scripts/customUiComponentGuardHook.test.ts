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
  repo.write("src/ui/custom-ui-components/Existing.tsx", "export const a = 1;\n");
  repo.write("src/ui/custom-ui-components/allowed.json", "{}\n");
  repo.write("scripts/customUiComponentGuard.ts", "\n");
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
      evaluateStdin(stdin(repo, `${repo.dir}/src/ui/custom-ui-components/New.tsx`))?.kind,
    ).toBe("ask");
  });

  it("asks about a new file in a subfolder of the folder", () => {
    const repo = repoWithComponent();

    expect(
      evaluateStdin(stdin(repo, `${repo.dir}/src/ui/custom-ui-components/deep/New.tsx`))?.kind,
    ).toBe("ask");
  });

  it("lets an existing component be edited", () => {
    const repo = repoWithComponent();
    const text = stdin(repo, `${repo.dir}/src/ui/custom-ui-components/Existing.tsx`, {}, "Edit");

    expect(evaluateStdin(text)).toBeUndefined();
  });

  it.each([
    "src/ui/custom-ui-components/allowed.json",
    "src/ui/custom-ui-components/allowed.test.ts",
    ".claude/settings.json",
    "scripts/customUiComponentGuard.ts",
    "scripts/customUiComponentGuard.test.ts",
    "scripts/customUiComponentGuardHook.ts",
    "scripts/customUiComponentGuardHook.test.ts",
  ])("asks about %s even when it exists", (path) => {
    const repo = repoWithComponent();
    repo.write(path, "{}\n");

    expect(evaluateStdin(stdin(repo, `${repo.dir}/${path}`, {}, "Edit"))?.kind).toBe("ask");
  });

  it("ignores a test file beside a component", () => {
    const repo = repoWithComponent();

    expect(
      evaluateStdin(stdin(repo, `${repo.dir}/src/ui/custom-ui-components/Existing.test.tsx`)),
    ).toBeUndefined();
  });

  it.each([
    "src/UI/Custom-UI-Components/New.tsx",
    "src/ui/CUSTOM-ui-components/allowed.json",
    "SCRIPTS/customuicomponentguard.ts",
  ])("asks about %s whatever its letter case", (path) => {
    const repo = repoWithComponent();

    expect(evaluateStdin(stdin(repo, `${repo.dir}/${path}`))?.kind).toBe("ask");
  });

  it("asks about a file in another checkout than the session's", () => {
    const session = repoWithComponent();
    const other = repoWithComponent();
    mkdirSync(join(other.dir, "src/ui/custom-ui-components/deeper"), { recursive: true });

    expect(
      evaluateStdin(stdin(session, `${other.dir}/src/ui/custom-ui-components/deeper/New.tsx`))
        ?.kind,
    ).toBe("ask");
  });

  it("asks about a file in a worktree of the session's repo", () => {
    const repo = repoWithComponent();
    repo.git("worktree", "add", "-b", "other", join(repo.dir, ".claude/worktrees/other"));

    expect(
      evaluateStdin(
        stdin(repo, `${repo.dir}/.claude/worktrees/other/src/ui/custom-ui-components/New.tsx`),
      )?.kind,
    ).toBe("ask");
  });

  it("denies a sub-agent and tells it to report to its parent", () => {
    const repo = repoWithComponent();
    const decision = evaluateStdin(
      stdin(repo, `${repo.dir}/src/ui/custom-ui-components/New.tsx`, { agent_id: "agent-1" }),
    );

    expect(decision?.kind).toBe("deny");
    expect(decision?.reason).toContain("A sub-agent cannot ask the owner");
  });

  it("does not tell the main session to report to a parent", () => {
    const repo = repoWithComponent();
    const decision = evaluateStdin(stdin(repo, `${repo.dir}/src/ui/custom-ui-components/New.tsx`));

    expect(decision?.reason).not.toContain("sub-agent");
  });

  it("resolves a relative path against the repo root", () => {
    const repo = repoWithComponent();

    expect(evaluateStdin(stdin(repo, "src/ui/custom-ui-components/New.tsx"))?.kind).toBe("ask");
  });

  it.each(["src/ui/Other.tsx", "src/ui/custom-ui-components-extra/New.tsx", "docs/design.md"])(
    "ignores %s",
    (path) => {
      const repo = repoWithComponent();

      expect(evaluateStdin(stdin(repo, `${repo.dir}/${path}`))).toBeUndefined();
    },
  );

  it("ignores a file outside the repo", () => {
    const repo = repoWithComponent();

    expect(
      evaluateStdin(stdin(repo, "/somewhere/else/custom-ui-components/New.tsx")),
    ).toBeUndefined();
  });

  it.each([
    "cp A.tsx src/ui/custom-ui-components/",
    "mv a src/ui/custom-ui-components/b",
    "rm src/ui/custom-ui-components/Existing.tsx",
    "rmdir src/ui/custom-ui-components/deep",
    "echo x | tee src/ui/custom-ui-components/x",
    "touch src/ui/custom-ui-components/x",
    "install a src/ui/custom-ui-components/x",
    "ln -s a src/ui/custom-ui-components/x",
    "rsync -a a/ src/ui/custom-ui-components/",
    "dd of=src/ui/custom-ui-components/x",
    "truncate -s 0 src/ui/custom-ui-components/x",
    "mkdir src/ui/custom-ui-components/deep",
    "chmod +x src/ui/custom-ui-components/x",
    "echo x > src/ui/custom-ui-components/x",
    "echo x >> src/ui/custom-ui-components/x",
    "echo x >| src/ui/custom-ui-components/x",
    "echo x 2> src/ui/custom-ui-components/x",
    "ls src/ui/custom-ui-components > list.txt",
    "sed -i s/a/b/ src/ui/Custom-UI-Components/x",
    "sed -i.bak s/a/b/ src/ui/custom-ui-components/x",
    "sed --in-place s/a/b/ src/ui/custom-ui-components/x",
    "perl -pi -e s/a/b/ src/ui/custom-ui-components/x",
    "perl -i.bak x src/ui/custom-ui-components/x",
    "node -e 'fs.rmSync(1)' src/ui/custom-ui-components",
    "node --eval x src/ui/custom-ui-components",
    "node -p x src/ui/custom-ui-components",
    "python -c x src/ui/custom-ui-components",
    "python3 -c x src/ui/custom-ui-components",
    "perl -e x src/ui/custom-ui-components",
    "ruby -e x src/ui/custom-ui-components",
    "bash -c 'x' src/ui/custom-ui-components",
    "sh -c x src/ui/custom-ui-components",
    "zsh -lc x src/ui/custom-ui-components",
    "git checkout -- src/ui/custom-ui-components",
    "git restore src/ui/custom-ui-components",
    "git apply src/ui/custom-ui-components.patch",
    "git am src/ui/custom-ui-components.patch",
    "git rebase origin/main src/ui/custom-ui-components",
    "git reset --hard src/ui/custom-ui-components",
    "git clean -fd src/ui/custom-ui-components",
    "git rm src/ui/custom-ui-components/Existing.tsx",
    "git mv src/ui/custom-ui-components/Existing.tsx x.tsx",
    "git commit -m x src/ui/custom-ui-components",
    "git merge src/ui/custom-ui-components",
    "git cherry-pick src/ui/custom-ui-components",
    "git revert src/ui/custom-ui-components",
    "git stash push src/ui/custom-ui-components",
    "git switch src/ui/custom-ui-components",
    "git -C . -c core.x=1 checkout src/ui/custom-ui-components",
    "find src/ui/custom-ui-components -delete",
    "FOO=1 sudo -E rm src/ui/custom-ui-components/x",
    "env command /bin/rm src/ui/custom-ui-components/x",
    "ls src/ui/custom-ui-components && rm x",
    "ls src/ui/custom-ui-components; cp a b",
    "ls src/ui/custom-ui-components | xargs rm",
    "for f in src/ui/custom-ui-components/*; do rm $f; done",
    "cat src/ui/custom-ui-components/x\nrm y",
    'eval "ls src/ui/custom-ui-components"',
    "ls $(echo src/ui/custom-ui-components)",
    "ls `echo src/ui/custom-ui-components`",
    "$CMD src/ui/custom-ui-components",
    "source src/ui/custom-ui-components/x",
  ])("asks about the Bash command %s", (command) => {
    const repo = repoWithComponent();

    expect(evaluateStdin(bash(repo, command))?.kind).toBe("ask");
  });

  it.each([
    "ls src/ui/custom-ui-components",
    "ls -la src/ui/Custom-UI-Components",
    "grep -rn foo src/ui/custom-ui-components",
    "rg foo src/ui/custom-ui-components",
    "cat src/ui/custom-ui-components/allowed.json",
    "wc -l src/ui/custom-ui-components/*.tsx",
    "git diff origin/main -- src/ui/custom-ui-components",
    "git log --oneline -- src/ui/custom-ui-components",
    "git show HEAD:src/ui/custom-ui-components/allowed.json",
    "git -C . diff src/ui/custom-ui-components",
    "git status -- src/ui/custom-ui-components",
    "pnpm test src/ui/custom-ui-components",
    "pnpm exec vitest run src/ui/custom-ui-components",
    "npm exec vitest src/ui/custom-ui-components",
    "pnpm dlx x src/ui/custom-ui-components",
    "node scripts/customUiComponentGuard.ts",
    "node --experimental-strip-types scripts/customUiComponentGuard.ts",
    "sed -n 1,5p src/ui/custom-ui-components/allowed.json",
    "find src/ui/custom-ui-components -name '*.tsx'",
    "rg foo src/ui/custom-ui-components 2>&1",
    "rg foo src/ui/custom-ui-components 2>/dev/null",
    "rg foo src/ui/custom-ui-components &>/dev/null",
    "FOO=1 ls src/ui/custom-ui-components",
    "(ls src/ui/custom-ui-components)",
    "ls src/ui/custom-ui-components &&",
    "git",
    "git -C",
  ])("lets the read-only Bash command %s through", (command) => {
    const repo = repoWithComponent();

    expect(evaluateStdin(bash(repo, command))).toBeUndefined();
  });

  it("asks about a write to the folder whatever the letter case of its path", () => {
    const repo = repoWithComponent();

    expect(evaluateStdin(bash(repo, "cp a SRC/UI/CUSTOM-UI-COMPONENTS/x"))?.kind).toBe("ask");
  });

  it("lets a sub-agent's read-only Bash command through", () => {
    const repo = repoWithComponent();

    expect(
      evaluateStdin(bash(repo, "ls src/ui/custom-ui-components", { agent_id: "a" })),
    ).toBeUndefined();
  });

  it("denies a sub-agent's writing Bash command with the sub-agent wording", () => {
    const repo = repoWithComponent();
    const decision = evaluateStdin(
      bash(repo, "echo x > src/ui/custom-ui-components/x", { agent_id: "a" }),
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
    const text = stdin(repo, `${repo.dir}/src/ui/custom-ui-components/New.tsx`, {}, "Read");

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
    expect(isGuarded("src/ui/custom-ui-components/A.tsx", false)).toBe(true);
    expect(isGuarded("src/ui/custom-ui-components/A.tsx", true)).toBe(false);
  });

  it("does not guard a test file beside a component, but guards allowed.test.ts", () => {
    expect(isGuarded("src/ui/custom-ui-components/A.test.tsx", false)).toBe(false);
    expect(isGuarded("src/ui/custom-ui-components/allowed.test.ts", true)).toBe(true);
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
