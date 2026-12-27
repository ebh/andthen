import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

/** A legal or help text: its path from the repo root, and the git hash of its exact content. */
export type LegalText = z.infer<typeof legalTextSchema>;

const legalTextSchema = z.object({ path: z.string(), blob: z.string() });

const TEXT_PATHS = ["legal/**/*.md", "help-docs/**/*.md"].map((glob) => `:(top,glob)${glob}`);

/** The texts that the checked-out branch's commits add or change since `origin/main`. */
export function newTexts(cwd: string): LegalText[] {
  const base = git(cwd, ["merge-base", "origin/main", "HEAD"]).trim();
  const paths = lines(
    git(cwd, [
      "diff",
      "--name-only",
      "--no-renames",
      "--diff-filter=d",
      base,
      "HEAD",
      "--",
      ...TEXT_PATHS,
    ]),
  );

  return paths.map((path) => ({ path, blob: git(cwd, ["rev-parse", `HEAD:${path}`]).trim() }));
}

/** The paths of texts with content that isn't committed. */
export function uncommittedTexts(cwd: string): string[] {
  const status = git(cwd, ["status", "--porcelain", "--untracked-files=all", "--", ...TEXT_PATHS]);

  return lines(status).map((line) => line.slice(3));
}

export function unreviewedTexts(cwd: string): LegalText[] {
  const reviewed = readReviewedTexts(cwd);

  return newTexts(cwd).filter(
    ({ path, blob }) => !reviewed.some((text) => text.path === path && text.blob === blob),
  );
}

/** Adds to the reviewed texts and keeps the earlier ones, which other branches may hold. */
export function recordReviewedTexts(cwd: string, texts: LegalText[]): void {
  const record = recordPath(cwd);
  mkdirSync(dirname(record), { recursive: true });
  writeFileSync(record, JSON.stringify([...readReviewedTexts(cwd), ...texts]));
}

function readReviewedTexts(cwd: string): LegalText[] {
  const record = recordPath(cwd);

  return existsSync(record)
    ? z.array(legalTextSchema).parse(JSON.parse(readFileSync(record, "utf8")))
    : [];
}

/** In the git common dir, which every worktree of a clone shares. */
function recordPath(cwd: string): string {
  const commonDir = git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim();

  return join(commonDir, "legal-reviews.json");
}

function lines(text: string): string[] {
  return text.split("\n").filter((line) => line !== "");
}

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}
