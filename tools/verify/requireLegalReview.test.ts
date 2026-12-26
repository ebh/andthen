import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createTestRepo, type TestRepo } from "./testGitRepo.ts";

const POLICY = "legal/privacy-policy/v2.md";
const HELP_DOC = "help-docs/blocking-a-writer.md";

let repo: TestRepo;

beforeEach(() => {
  repo = createTestRepo();
  repo.write("legal/privacy-policy/v1.md", "Version 1");
  repo.commit("Add version 1");
  repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
  repo.git("switch", "-c", "feature");
});

afterEach(() => {
  repo.remove();
});

function run(
  script: string,
  { args = [], input = "", cwd = repo.dir }: { args?: string[]; input?: string; cwd?: string },
): { status: number | null; stderr: string } {
  const { status, stderr } = spawnSync(
    process.execPath,
    [join(import.meta.dirname, script), ...args],
    { cwd, input, encoding: "utf8" },
  );

  return { status, stderr };
}

function hook(command: string, cwd = repo.dir): { status: number | null; stderr: string } {
  return run("requireLegalReview.ts", {
    input: JSON.stringify({
      tool_name: "Bash",
      tool_input: { command, description: "Lint, commit and publish" },
      cwd,
    }),
    cwd,
  });
}

function review(...files: string[]): number | null {
  return run("recordLegalReview.ts", { args: files }).status;
}

function commitText(path: string, content: string): void {
  repo.write(path, content);
  repo.commit("Change a text");
}

describe("the legal review hook", () => {
  it.each([
    "git push",
    "git push -u origin feature",
    "git -C . push --force-with-lease",
    "pnpm lint && git push",
    "pnpm lint\ngit push",
    "git add .\n\tgit push",
    "git \\\n  push",
    "gh pr create --draft",
    "gh pr new",
    "gh -R owner/repo pr create",
    "gh stack submit --auto",
    "gh stack push",
    "gh stack sync",
  ])("blocks %j while a new version has no review", (command) => {
    commitText(POLICY, "Version 2");

    const { status, stderr } = hook(command);

    expect(status).toBe(2);
    expect(stderr).toContain(POLICY);
  });

  it.each([
    "ls",
    "git status",
    "git stash push",
    "git log --grep push",
    "gh pr view 1",
    "gh issue create",
  ])("lets %j through", (command) => {
    commitText(POLICY, "Version 2");

    expect(hook(command).status).toBe(0);
  });

  it("lets a push through when the branch changes no legal document or help doc", () => {
    commitText("src/shared/a.ts", "export const a = 2;\n");

    expect(hook("git push").status).toBe(0);
  });

  it("names only the texts without a review", () => {
    commitText(POLICY, "Version 2");
    review(POLICY);
    commitText(HELP_DOC, "Steps");

    const { stderr } = hook("git push");

    expect(stderr).toContain(HELP_DOC);
    expect(stderr).not.toContain(POLICY);
  });

  it("lets a reviewed text through, until it is edited", () => {
    commitText(POLICY, "Version 2");
    expect(review(POLICY)).toBe(0);
    expect(hook("git push").status).toBe(0);

    commitText(POLICY, "Version 2, edited");

    expect(hook("git push").status).toBe(2);
  });

  it("keeps a review through a rebase and in another worktree", () => {
    commitText(POLICY, "Version 2");
    review(POLICY);
    repo.git("commit", "--amend", "-m", "Reword");
    const worktree = join(repo.dir, "worktree");
    repo.git("worktree", "add", "-b", "other", worktree);

    expect(hook("git push", worktree).status).toBe(0);
  });

  it.each([
    "cd DIR && git push",
    "cd DIR\ngit push",
    "set -e; cd DIR; git push",
    "git -C DIR push",
    "git -C . fetch && git -C DIR push",
  ])("judges the worktree that %j names", (command) => {
    const clean = join(repo.dir, "clean");
    repo.git("worktree", "add", "-b", "clean", clean, "origin/main");
    commitText(POLICY, "Version 2");

    expect(hook(command.replace("DIR", repo.dir), clean).status).toBe(2);
    expect(hook(command.replace("DIR", clean)).status).toBe(0);
  });

  it.each(['git -C "$PWD" push', "cd $HOME_OF_REPO && git push"])(
    "judges its own checkout when %j names a directory it cannot read",
    (command) => {
      expect(hook(command).status).toBe(0);
      commitText(POLICY, "Version 2");
      expect(hook(command).status).toBe(2);
    },
  );

  it("lets a commit through while a text is a draft", () => {
    repo.write(POLICY, "Version 2");

    expect(hook("git commit -m 'Explain the hook'").status).toBe(0);
    expect(hook("git push").status).toBe(0);
  });

  it("blocks a line that commits a text and then pushes it", () => {
    repo.write(POLICY, "Version 2");

    expect(hook("git add -A && git commit -m x && git push").status).toBe(2);
  });

  it("blocks a push it cannot check", () => {
    repo.git("update-ref", "-d", "refs/remotes/origin/main");

    expect(hook("git push").status).toBe(2);
  });
});

describe("pnpm legal:reviewed", () => {
  it("refuses a text with uncommitted edits", () => {
    commitText(POLICY, "Version 2");
    repo.write(POLICY, "Version 2, edited");

    expect(review(POLICY)).toBe(1);
  });

  it("records nothing when one of the files is refused", () => {
    commitText(POLICY, "Version 2");

    expect(review(POLICY, "src/shared/a.ts")).toBe(1);
    expect(hook("git push").status).toBe(2);
  });

  it("refuses to run without a file", () => {
    expect(review()).toBe(1);
  });
});
