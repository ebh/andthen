import { baseRefFor } from "./branchChanges.ts";
import { stackBaseBranch } from "./stackParent.ts";

/**
 * The ref `pnpm stryker:changed` diffs against: the `--base` argument, else the base the PR hook
 * would pick for `gh stack submit` from this branch, which is `origin/main` outside a stack.
 */
export function baseRefForRun(args: string[], topLevel: string): string {
  if (args.length === 0) {
    return baseRefFor(topLevel, stackBaseBranch(topLevel));
  }

  const [flag, ref, ...rest] = args;
  if (
    flag === "--base" &&
    ref !== undefined &&
    ref !== "" &&
    !ref.startsWith("-") &&
    rest.length === 0
  ) {
    return ref;
  }

  throw new Error("Usage: pnpm stryker:changed [--base <ref>]");
}
