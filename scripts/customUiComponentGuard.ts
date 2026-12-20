#!/usr/bin/env node
import { readFileSync } from "node:fs";

// The entry of the PreToolUse hook that challenges a new custom UI component. It imports only
// `node:` modules, and loads the logic in `customUiComponentGuardHook.ts` inside a try, because a
// hook that crashes with any exit code but 2 lets the call through. A failure on a call that
// touches the guarded paths exits 2 and so blocks it. Any other call is let through, so a broken
// `node_modules` does not block every edit.
if (import.meta.main) {
  const rawStdin = readFileSync(0, "utf8");
  try {
    const { evaluateStdin, hookOutput } = await import("./customUiComponentGuardHook.ts");
    const output = hookOutput(evaluateStdin(rawStdin));
    if (output !== undefined) {
      console.log(output);
    }
  } catch (error) {
    const message = failureMessage(rawStdin, error);
    if (message !== undefined) {
      console.error(message);
      process.exit(2);
    }
  }
}

/** The stderr text after a failure: a message when the call is a Write, Edit or Bash that mentions a guarded path, else nothing. */
export function failureMessage(rawStdin: string, error: unknown): string | undefined {
  const isGuardedTool = /"tool_name"\s*:\s*"(Write|Edit|Bash)"/.test(rawStdin);
  const mentionsGuardedPath =
    /ui-components\/custom|customUiComponentGuard|\.claude\/settings\.json/i.test(rawStdin);
  if (!isGuardedTool || !mentionsGuardedPath) {
    return undefined;
  }

  const reason = error instanceof Error ? error.message : String(error);

  return `Blocked: the custom UI component guard failed, so this call cannot be checked: ${reason}`;
}
