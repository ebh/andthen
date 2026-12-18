import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

/** Relative to the repo top level. `reports/` is gitignored. */
export const PASS_RECORD_PATH = "reports/stryker-changed-pass";

const PassRecord = z.object({ base: z.string(), patchId: z.string() });

export type PassRecord = z.infer<typeof PassRecord>;

/** The base without its `origin/` prefix, so `origin/parent` and a local `parent` are one base. */
export function baseName(ref: string): string {
  return ref.replace(/^origin\//, "");
}

/**
 * A stable id for the branch's committed change: the patch-id of `git diff <base>...HEAD`, where
 * `base` is a ref or commit.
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

/** Ignores a record in an older format, which names no base. */
export function readPassRecord(topLevel: string): PassRecord | undefined {
  const path = join(topLevel, PASS_RECORD_PATH);
  if (!existsSync(path)) {
    return undefined;
  }

  try {
    return PassRecord.parse(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return undefined;
  }
}

export function writePassRecord(topLevel: string, record: PassRecord): void {
  const path = join(topLevel, PASS_RECORD_PATH);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(record)}\n`);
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
