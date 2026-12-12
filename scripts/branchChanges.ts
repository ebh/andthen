import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import type { FileChange, ScopeInput } from "./strykerScope.ts";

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

export function mergeBase(topLevel: string): string {
  try {
    git(topLevel, ["rev-parse", "--verify", "--quiet", "origin/main"]);
  } catch {
    throw new Error("origin/main does not exist. Run `git fetch origin main` first.");
  }

  return git(topLevel, ["merge-base", "origin/main", "HEAD"]).trim();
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

  return {
    changes: committedOnly ? committedChanges(topLevel, base) : workingTreeChanges(topLevel, base),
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
  };
}

function committedChanges(topLevel: string, base: string): FileChange[] {
  return parseNameStatus(
    git(topLevel, ["diff", "--name-status", "--no-renames", "-z", `${base}...HEAD`]),
  );
}

function workingTreeChanges(topLevel: string, base: string): FileChange[] {
  const tracked = parseNameStatus(
    git(topLevel, ["diff", "--name-status", "--no-renames", "-z", base]),
  );
  const untracked = splitNul(git(topLevel, ["ls-files", "--others", "--exclude-standard", "-z"]));

  return [...tracked, ...untracked.map((path): FileChange => ({ status: "A", path }))];
}

function existsAtHead(topLevel: string, path: string): boolean {
  try {
    git(topLevel, ["cat-file", "-e", `HEAD:${path}`]);
    return true;
  } catch {
    return false;
  }
}

/** Parses `git diff --name-status --no-renames -z`: `<status> NUL <path> NUL` pairs. */
export function parseNameStatus(output: string): FileChange[] {
  const fields = splitNul(output);
  const changes: FileChange[] = [];

  for (let i = 0; i < fields.length; i += 2) {
    const status = fields[i];
    const path = fields[i + 1];
    if (path === undefined) {
      throw new Error(`Unexpected git diff output: no path after status ${status ?? ""}`);
    }

    changes.push({ status: parseStatus(status, path), path });
  }

  return changes;
}

function parseStatus(status: string | undefined, path: string): FileChange["status"] {
  // A type change (T) rewrites the file in place, so it counts as a modification.
  if (status === "A" || status === "D") {
    return status;
  }
  if (status === "M" || status === "T") {
    return "M";
  }

  throw new Error(`Unexpected git status ${status ?? ""} for ${path}`);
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
