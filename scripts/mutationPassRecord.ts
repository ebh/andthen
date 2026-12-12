import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Relative to the repo top level. `reports/` is gitignored. */
export const PASS_RECORD_PATH = "reports/stryker-changed-pass";

/**
 * A stable id for the branch's committed change: the patch-id of `git diff <base>...HEAD`.
 * It survives a rebase that leaves the change itself alone. Empty when the branch changes nothing.
 */
export function patchId(topLevel: string, base: string): string {
  const diff = git(topLevel, ["diff", `${base}...HEAD`]);
  if (diff === "") {
    return "";
  }

  // `--verbatim` keeps whitespace. `--stable` drops it, so a whitespace-only edit inside a string
  // or regex literal would keep the same id although Stryker never tested it.
  const output = execFileSync("git", ["patch-id", "--verbatim"], {
    cwd: topLevel,
    encoding: "utf8",
    input: diff,
  });

  return firstWord(output);
}

export function readPassRecord(topLevel: string): string | undefined {
  const path = join(topLevel, PASS_RECORD_PATH);
  if (!existsSync(path)) {
    return undefined;
  }

  return readFileSync(path, "utf8").trim();
}

export function writePassRecord(topLevel: string, id: string): void {
  const path = join(topLevel, PASS_RECORD_PATH);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${id}\n`);
}

export type RecordCheck = {
  startedClean: boolean;
  cleanNow: boolean;
  startId: string;
  idNow: string;
};

/** Why a passing run must not be recorded, or undefined when it may be. */
export function whyNoRecord({
  startedClean,
  cleanNow,
  startId,
  idNow,
}: RecordCheck): string | undefined {
  if (!startedClean) {
    return "the working tree had uncommitted changes when the run started, and the PR hook checks the committed branch.";
  }
  if (!cleanNow) {
    return "the working tree has uncommitted changes, and the PR hook checks the committed branch.";
  }
  if (idNow !== startId) {
    return "the branch's commits changed during the run, so the result does not cover them.";
  }

  return undefined;
}

/** The first whitespace-separated word of `git patch-id` output, which is `<patch-id> <commit>`. */
export function firstWord(output: string): string {
  return output.trim().split(/\s+/)[0] ?? "";
}

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}
