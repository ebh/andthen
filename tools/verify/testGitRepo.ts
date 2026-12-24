import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export type TestRepo = {
  dir: string;
  /** The commit the base files were committed in. */
  base: string;
  write: (path: string, content: string) => void;
  git: (...args: string[]) => string;
  /** Stages everything and commits it. */
  commit: (message: string) => void;
  remove: () => void;
};

/**
 * Deletes every `GIT_*` variable from this process. Git exports `GIT_DIR` and others under
 * `git rebase --exec`, and they outrank the working directory, so git run by a test, or by the code
 * it tests, would write to the real repo.
 */
export function clearGitEnvironment(): void {
  for (const name of Object.keys(process.env)) {
    if (name.startsWith("GIT_")) {
      Reflect.deleteProperty(process.env, name);
    }
  }
}

/** A throwaway git repo on `main` with one commit holding a package.json, a Stryker config and `src/shared/a.ts`. */
export function createTestRepo(): TestRepo {
  clearGitEnvironment();
  const dir = mkdtempSync(join(tmpdir(), "test-repo-"));
  const git = (...args: string[]): string =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const write = (path: string, content: string): void => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  };
  const commit = (message: string): void => {
    git("add", "-A");
    git("commit", "-m", message);
  };

  git("init", "-b", "main");
  git("config", "user.name", "test");
  git("config", "user.email", "test@example.com");
  git("config", "commit.gpgsign", "false");
  write("package.json", JSON.stringify({ dependencies: { zod: "4.0.0" } }));
  write(
    "stryker.config.json",
    JSON.stringify({ mutate: ["src/shared/**/*.ts"], plugins: ["./scripts/plugin.ts"] }),
  );
  write("src/shared/a.ts", "export const a = 1;\n");
  commit("base");

  return {
    dir,
    base: git("rev-parse", "HEAD").trim(),
    write,
    git,
    commit,
    remove: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
