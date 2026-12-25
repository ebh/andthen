import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

import { isUnmergedBranch } from "./branchChanges.ts";

export const TRUNK_BRANCH = "main";

export type StackPosition = {
  /** The branch a PR for this one targets, or undefined when a branch below has no PR yet. */
  parent: string | undefined;
  /** Branches above this one that `gh stack submit` would raise without a check. */
  unraisedAbove: string[];
  /** The branch is in more than one stack, so the branches above it are unknown. */
  ambiguous: boolean;
};

const PullRequest = z.object({
  number: z.number(),
  id: z.string(),
  url: z.string(),
  merged: z.boolean().default(false),
});

const StackEntry = z.object({ branch: z.string(), pullRequest: z.unknown().optional() });

type StackEntry = z.infer<typeof StackEntry>;

const GhStackFile = z.object({
  stacks: z.array(
    z.object({ trunk: z.object({ branch: z.string() }), branches: z.array(StackEntry) }),
  ),
});

/**
 * Where `branch` sits in the gh-stack stack that holds it, or undefined when it is in no stack.
 * A branch in several stacks has no parent and is marked ambiguous. A branch is left out when it is
 * not live, or when gh-stack has marked its PR merged. The parent is the nearest remaining branch
 * below, else the trunk.
 */
export function stackPositionIn(
  ghStackFile: string,
  branch: string,
  isLive: (branch: string) => boolean,
): StackPosition | undefined {
  const { stacks } = GhStackFile.parse(JSON.parse(ghStackFile));
  const holding = stacks.filter((stack) => stack.branches.some((entry) => entry.branch === branch));
  const [stack] = holding;
  if (stack === undefined) {
    return undefined;
  }
  if (holding.length !== 1) {
    return { parent: undefined, unraisedAbove: [], ambiguous: true };
  }

  const isStillToMerge = (entry: StackEntry): boolean =>
    isLive(entry.branch) && !hasMergedPullRequest(entry);
  const index = stack.branches.findIndex((entry) => entry.branch === branch);
  const below = stack.branches.slice(0, index).filter(isStillToMerge);
  const above = stack.branches.slice(index + 1).filter(isStillToMerge);
  const unraisedAbove = above
    .filter((entry) => !hasPullRequest(entry))
    .map((entry) => entry.branch);
  const parent = below.every(hasPullRequest)
    ? (below.at(-1)?.branch ?? stack.trunk.branch)
    : undefined;

  return { parent, unraisedAbove, ambiguous: false };
}

function hasMergedPullRequest(entry: StackEntry): boolean {
  return PullRequest.safeParse(entry.pullRequest).data?.merged === true;
}

function hasPullRequest(entry: StackEntry): boolean {
  return PullRequest.safeParse(entry.pullRequest).success;
}

/** The current branch's place in its gh-stack stack, read from `<git dir>/gh-stack`, which worktrees share. */
export function stackPositionOfCurrentBranch(topLevel: string): StackPosition | undefined {
  const branch = gitOutput(topLevel, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const commonDir = resolve(topLevel, gitOutput(topLevel, ["rev-parse", "--git-common-dir"]));
  const file = resolve(commonDir, "gh-stack");
  if (!existsSync(file)) {
    return undefined;
  }

  return stackPositionIn(readFileSync(file, "utf8"), branch, (other) =>
    isUnmergedBranch(topLevel, other),
  );
}

/** The branch the current branch's PR targets: its stack parent, else `main`. */
export function stackBaseBranch(topLevel: string): string {
  return stackPositionOfCurrentBranch(topLevel)?.parent ?? TRUNK_BRANCH;
}

function gitOutput(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}
