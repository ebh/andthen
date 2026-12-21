#!/usr/bin/env node
import { readFileSync } from "node:fs";

// The entry of the PreToolUse hook that blocks `gh pr create`, `gh stack submit` and
// `gh stack link` until `pnpm stryker:changed` has passed. It imports only `node:` modules. It loads
// the logic in `mutationPassHook.ts` only when the input could be a raise, because that logic
// brings in the TypeScript compiler and a plain command should not pay for it. The load sits in a
// try, because a hook that crashes with any exit code but 2 lets the command run. Failing closed on
// every command would block `pnpm install` in a fresh worktree, so a failure denies only a command
// that looks like a raise.
if (import.meta.main) {
  const rawStdin = readFileSync(0, "utf8");
  let output: string | undefined;
  try {
    if (mightRaiseAPr(rawStdin)) {
      const { evaluateStdin, hookOutput } = await import("./mutationPassHook.ts");
      output = hookOutput(evaluateStdin(rawStdin));
    }
  } catch (error) {
    output = denyOnLoadFailure(rawStdin, error);
  }
  if (output !== undefined) {
    console.log(output);
  }
}

/** A loose test, so a plain command skips loading the hook. The hook's own parser makes the exact call. */
export function mightRaiseAPr(rawStdin: string): boolean {
  return /\bgh\b/.test(rawStdin) && /create|submit|link/.test(rawStdin);
}

/** The hook's stdout after a failure: a deny when the stdin text looks like a PR raise, else nothing. */
export function denyOnLoadFailure(rawStdin: string, error: unknown): string | undefined {
  if (!/\bgh\b[^\n]*\b(pr\s+create|stack\s+(submit|link))\b/.test(rawStdin)) {
    return undefined;
  }

  const message = error instanceof Error ? error.message : String(error);

  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: `Blocked: the mutation-pass check failed: ${message}`,
    },
  });
}
