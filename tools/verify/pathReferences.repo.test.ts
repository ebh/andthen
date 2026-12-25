import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  findDeadReferences,
  frontmatterPaths,
  hookCommandPaths,
  markdownCodeWords,
  markdownLinkTargets,
  packageScriptWords,
  pathOfProseWord,
  pathOfWord,
  quotedStrings,
  rootNamesOf,
  strykerPaths,
  workflowPaths,
} from "./pathReferences.ts";
import type { PathReference } from "./pathReferences.ts";
import { clearGitEnvironment } from "./testGitRepo.ts";

const topLevel = join(dirname(fileURLToPath(import.meta.url)), "../..");

clearGitEnvironment();

// Pins that a path to a file you just made passes before it is staged, and that a file deleted
// from disk but still in the index does not count.
const files = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
  { cwd: topLevel, encoding: "utf8" },
)
  .split("\0")
  .filter((file) => file !== "" && existsSync(join(topLevel, file)));

const rootNames = rootNamesOf(files);

function read(path: string): string {
  return readFileSync(join(topLevel, path), "utf8");
}

function filesMatching(pattern: RegExp): string[] {
  return files.filter((file) => pattern.test(file));
}

function references(
  sources: string[],
  valuesOf: (text: string, path: string) => string[],
  readPath = pathOfWord,
): PathReference[] {
  return sources.flatMap((source) =>
    valuesOf(read(source), source).flatMap((word) => {
      const value = readPath(word, rootNames);

      return value === undefined ? [] : [{ source, value }];
    }),
  );
}

const markdownFiles = filesMatching(/^(docs\/.*|\.claude\/(rules|skills)\/.*|README|CLAUDE)\.md$/);

describe("paths named by config, workflows, hooks and docs", () => {
  const groups: Record<string, PathReference[]> = {
    "rule paths: filters": references(
      filesMatching(/^\.claude\/rules\/[^/]+\.md$/),
      frontmatterPaths,
    ),
    "Stryker config": references(["stryker.config.json"], strykerPaths),
    "Vitest, ESLint, oxlint and tsconfig files": references(
      [
        "vitest.config.ts",
        "eslint.config.ts",
        ".oxlintrc.json",
        ...filesMatching(/^tsconfig[^/]*\.json$/),
      ],
      quotedStrings,
    ),
    "workflow filters and node commands": references(
      filesMatching(/^\.github\/workflows\/[^/]+\.ya?ml$/),
      workflowPaths,
    ),
    "Claude Code hooks": references([".claude/settings.json"], hookCommandPaths),
    "package.json scripts": references(["package.json"], packageScriptWords, pathOfProseWord),
    "paths in docs": references(markdownFiles, markdownCodeWords, pathOfProseWord),
    "links in docs": references(markdownFiles, markdownLinkTargets),
  };

  it.each(Object.entries(groups))("%s all match a file", (_name, found) => {
    expect(found.length).toBeGreaterThan(0);
    const dead = findDeadReferences(found, files).map(({ source, value }) => `${source}: ${value}`);

    expect(dead).toEqual([]);
  });
});
