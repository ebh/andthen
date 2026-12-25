import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { differsOnlyInMovedImports } from "./importSpecifiers.ts";
import type { FileChange, ScopeInput } from "./strykerScope.ts";

export const DEFAULT_BASE_REF = "origin/main";

const StrykerConfig = z.object({
  mutate: z.array(z.string()),
  plugins: z.array(z.string()).default([]),
});

const PackageJson = z.object({
  dependencies: z.record(z.string(), z.string()).default({}),
  devDependencies: z.record(z.string(), z.string()).default({}),
});

export function topLevelOf(cwd: string): string {
  return git(cwd, ["rev-parse", "--show-toplevel"]).trim();
}

/**
 * The commit the branch's own changes start from. Only `origin/main` may have moved on since the
 * branch was cut. Any other base must be an ancestor of HEAD, so the diff holds exactly the
 * branch's own commits.
 */
export function mergeBase(topLevel: string, baseRef: string = DEFAULT_BASE_REF): string {
  try {
    git(topLevel, ["rev-parse", "--verify", "--quiet", `${baseRef}^{commit}`]);
  } catch {
    throw new Error(`${baseRef} does not exist. Run \`git fetch origin\` first.`);
  }
  if (baseRef !== DEFAULT_BASE_REF && !isAncestorOfHead(topLevel, baseRef)) {
    throw new Error(`${baseRef} is not an ancestor of HEAD. Rebase this branch onto it first.`);
  }

  return git(topLevel, ["merge-base", baseRef, "HEAD"]).trim();
}

/**
 * The ref to diff a PR against, given the name of the branch it targets. `origin/<name>` when it
 * exists, else a local branch of that name, which a stack's lower branch can be before it is pushed.
 */
export function baseRefFor(topLevel: string, branchName: string): string {
  if (branchName === "main") {
    return DEFAULT_BASE_REF;
  }
  if (branchName.startsWith("-") || /[\s~^:?*[\\]|\.\./.test(branchName)) {
    throw new Error(`"${branchName}" is not a branch name.`);
  }

  const existing = [`origin/${branchName}`, branchName].filter((ref) => refExists(topLevel, ref));
  const [first] = existing;
  if (first === undefined) {
    throw new Error(
      `The base branch ${branchName} does not exist. Run \`git fetch origin\` first.`,
    );
  }

  // The remote ref goes stale when the base branch is amended and the branch rebased onto the local one.
  const found = existing.find((ref) => isAncestorOfHead(topLevel, ref));
  if (found === undefined) {
    throw new Error(
      `${first} is not an ancestor of HEAD. Rebase this branch onto it first. If the PR for ${branchName} has merged, run \`gh stack rebase\`, then submit again or use \`--base main\`.`,
    );
  }

  return found;
}

/** Whether either the local or the remote ref of a branch holds work that `origin/main` does not. */
export function isUnmergedBranch(topLevel: string, branchName: string): boolean {
  return [`origin/${branchName}`, branchName]
    .filter((ref) => refExists(topLevel, ref))
    .some((ref) => !isAncestorOfMain(topLevel, ref));
}

function isAncestorOfMain(topLevel: string, ref: string): boolean {
  try {
    git(topLevel, ["merge-base", "--is-ancestor", ref, DEFAULT_BASE_REF]);
    return true;
  } catch {
    return false;
  }
}

function refExists(topLevel: string, ref: string): boolean {
  try {
    git(topLevel, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

function isAncestorOfHead(topLevel: string, ref: string): boolean {
  try {
    git(topLevel, ["merge-base", "--is-ancestor", ref, "HEAD"]);
    return true;
  } catch {
    return false;
  }
}

export function currentBranch(topLevel: string): string {
  return git(topLevel, ["rev-parse", "--abbrev-ref", "HEAD"]).trim();
}

export function isTreeClean(topLevel: string): boolean {
  return git(topLevel, ["status", "--porcelain"]) === "";
}

/**
 * What the branch changes against `base`. With `committedOnly`, only the committed branch counts:
 * the diff, `package.json`, `stryker.config.json` and file existence all come from `HEAD`, so an
 * untracked file or an uncommitted edit cannot change the scope. Without it, the working tree
 * counts too: uncommitted edits and untracked files.
 */
export function gatherScopeInput(
  topLevel: string,
  base: string,
  { committedOnly }: { committedOnly: boolean },
): ScopeInput {
  const config = StrykerConfig.parse(
    JSON.parse(
      committedOnly
        ? git(topLevel, ["show", "HEAD:stryker.config.json"])
        : readFileSync(join(topLevel, "stryker.config.json"), "utf8"),
    ),
  );

  const changes = committedOnly
    ? committedChanges(topLevel, base)
    : workingTreeChanges(topLevel, base);
  const renames = new Map(
    changes.flatMap((change) =>
      change.status === "R" ? [[change.from, change.path] as const] : [],
    ),
  );

  return {
    changes,
    mutate: config.mutate,
    plugins: config.plugins,
    baseDependencies: parseDependencies(git(topLevel, ["show", `${base}:package.json`])),
    currentDependencies: parseDependencies(
      committedOnly
        ? git(topLevel, ["show", "HEAD:package.json"])
        : readFileSync(join(topLevel, "package.json"), "utf8"),
    ),
    exists: (path) =>
      committedOnly ? existsAtHead(topLevel, path) : existsSync(join(topLevel, path)),
    changesOnlyImportSpecifiers: (change) => {
      const beforePath = change.status === "R" ? change.from : change.path;
      const before = git(topLevel, ["show", `${base}:${beforePath}`]);
      const after = committedOnly
        ? git(topLevel, ["show", `HEAD:${change.path}`])
        : readFileSync(join(topLevel, change.path), "utf8");

      return differsOnlyInMovedImports(before, after, {
        beforePath,
        afterPath: change.path,
        newPathByOldPath: renames,
        existsBefore: (path) => fileExistsAt(topLevel, base, path),
        existsAfter: (path) =>
          committedOnly
            ? fileExistsAt(topLevel, "HEAD", path)
            : existsSync(join(topLevel, path)) && statSync(join(topLevel, path)).isFile(),
      });
    },
  };
}

function committedChanges(topLevel: string, base: string): FileChange[] {
  return parseNameStatus(git(topLevel, ["diff", "--name-status", "-M", "-z", `${base}...HEAD`]));
}

function workingTreeChanges(topLevel: string, base: string): FileChange[] {
  const tracked = parseNameStatus(git(topLevel, ["diff", "--name-status", "-M", "-z", base]));
  const untracked = splitNul(git(topLevel, ["ls-files", "--others", "--exclude-standard", "-z"]));

  return [...tracked, ...untracked.map((path): FileChange => ({ status: "A", path }))];
}

function fileExistsAt(topLevel: string, ref: string, path: string): boolean {
  try {
    return git(topLevel, ["cat-file", "-t", `${ref}:${path}`]).trim() === "blob";
  } catch {
    return false;
  }
}

function existsAtHead(topLevel: string, path: string): boolean {
  try {
    git(topLevel, ["cat-file", "-e", `HEAD:${path}`]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Parses `git diff --name-status -M -z`: `<status> NUL <path> NUL` pairs, and for a rename
 * `R<similarity> NUL <old> NUL <new> NUL`.
 */
export function parseNameStatus(output: string): FileChange[] {
  const fields = splitNul(output);
  const changes: FileChange[] = [];

  for (let i = 0; i < fields.length;) {
    const status = fields[i] ?? "";
    const path = fields[i + 1];
    if (path === undefined) {
      throw new Error(`Unexpected git diff output: no path after status ${status}`);
    }

    if (status.startsWith("R")) {
      const renamedTo = fields[i + 2];
      if (renamedTo === undefined) {
        throw new Error(`Unexpected git diff output: no new path after rename of ${path}`);
      }
      changes.push({ status: "R", from: path, path: renamedTo });
      i += 3;
    } else {
      changes.push({ status: parseStatus(status, path), path });
      i += 2;
    }
  }

  return changes;
}

function parseStatus(status: string, path: string): "A" | "M" | "D" {
  // A type change (T) rewrites the file in place, so it counts as a modification.
  if (status === "A" || status === "D") {
    return status;
  }
  if (status === "M" || status === "T") {
    return "M";
  }

  throw new Error(`Unexpected git status ${status} for ${path}`);
}

function parseDependencies(packageJson: string): Record<string, string> {
  const parsed = PackageJson.parse(JSON.parse(packageJson));

  return { ...parsed.dependencies, ...parsed.devDependencies };
}

function splitNul(output: string): string[] {
  return output.split("\0").filter((field) => field !== "");
}

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}
