import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { z } from "zod";

import { uncommittedTexts, unreviewedTexts } from "./legalReviewRecord.ts";

const hookInputSchema = z.object({
  tool_input: z.object({ command: z.string() }),
  cwd: z.string(),
});

const GIT_PUSH = /\bgit(\s+-\S+(\s+[^-\s]\S*)?)*\s+push(?![\w-])/;
const GH_PUSH = /\bgh(\s+-\S+(\s+[^-\s]\S*)?)*\s+(pr\s+(create|new)|stack\s+(push|sync|submit))\b/;

/** The paths of the unreviewed texts that the hooked command would publish. */
export function textsBlocking(hookInput: string): string[] {
  const { tool_input, cwd } = hookInputSchema.parse(JSON.parse(hookInput));
  const command = tool_input.command.replaceAll("\\\n", " ");
  const push = GIT_PUSH.exec(command) ?? GH_PUSH.exec(command);
  if (push === null) {
    return [];
  }

  const checkout = checkoutPushed(command.slice(0, push.index), push[0], cwd);
  // A commit earlier in the same line hasn't run yet, so its texts are still uncommitted.
  const uncommitted = /\bgit\b.*\bcommit\b/s.test(command) ? uncommittedTexts(checkout) : [];
  const unreviewed = unreviewedTexts(checkout).map(({ path }) => path);

  return [...new Set([...uncommitted, ...unreviewed])];
}

/** The directory in `git -C <path> push` or in the last `cd <path>` before the push, else `cwd`. */
function checkoutPushed(before: string, push: string, cwd: string): string {
  const named =
    /\s-C\s+["']?([^"'\s]+)/.exec(push)?.[1] ??
    [...before.matchAll(/(?:^|[\n;&(])\s*cd\s+["']?([^"'\s;&]+)/g)].at(-1)?.[1];
  const checkout = resolve(cwd, (named ?? ".").replace(/^~(?=\/|$)/, homedir()));

  // A path with a shell variable names no directory here.
  return existsSync(checkout) ? checkout : cwd;
}
