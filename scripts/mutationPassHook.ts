import { z } from "zod";

import { gatherScopeInput, mergeBase, topLevelOf } from "./branchChanges.ts";
import { patchId, readPassRecord } from "./mutationPassRecord.ts";
import { strykerScope } from "./strykerScope.ts";
import type { Scope } from "./strykerScope.ts";

// The logic of the PR hook in `requireMutationPass.ts`, which loads this module so that a failure
// to load it (such as a missing `node_modules`) is caught there. The hook denies `gh pr create` and
// `gh stack submit` until `pnpm stryker:changed` has passed on the branch's committed changes.
export type Verdict = { allow: true } | { allow: false; reason: string };

export type HookInput = { command: string | undefined; cwd: string };

export type DecideInput = {
  command: string;
  scope: Scope;
  /** The patch-id stored by the last passing mutation run, if any. */
  record: string | undefined;
  /** The patch-id of the branch's committed changes now. */
  currentId: string;
};

const hookInputSchema = z.object({
  tool_input: z.object({ command: z.string().optional() }),
  cwd: z.string(),
});

/** Decides on the hook's stdin text. Throws when the input or git is not what it expects. */
export function evaluateStdin(text: string): Verdict {
  const { command, cwd } = parseHookInput(text);
  if (command === undefined || findPrRaise(command) === undefined) {
    return { allow: true };
  }

  const topLevel = topLevelOf(cwd);
  const base = mergeBase(topLevel);
  const scope = strykerScope(gatherScopeInput(topLevel, base, { committedOnly: true }));

  return decide({
    command,
    scope,
    record: readPassRecord(topLevel),
    currentId: patchId(topLevel, base),
  });
}

/** Reads the hook's stdin JSON. Throws on empty or invalid input. */
export function parseHookInput(text: string): HookInput {
  const input = hookInputSchema.parse(JSON.parse(text));

  return { command: input.tool_input.command, cwd: input.cwd };
}

/**
 * Returns `gh pr create` or `gh stack submit` as words when a command in the line raises a PR.
 * `--help` and `-h` only print usage, so they are not a raise. Not handled: keyword and group
 * forms (`if`, `{ }`), the `time`, `command` and `env` wrappers, and `gh api`.
 */
export function findPrRaise(command: string): string[] | undefined {
  for (const words of splitCommands(withoutHeredocBodies(command))) {
    const [path, group, action] = withoutAssignments(words);
    const program = path?.split("/").pop();
    const raisesPr =
      program === "gh" &&
      ((group === "pr" && action === "create") || (group === "stack" && action === "submit"));
    if (raisesPr && !asksForHelp(words)) {
      return [program, group, action];
    }
  }

  return undefined;
}

/** Drops the lines a heredoc feeds to its command, which are text and not commands. `<<<` is a here-string, not a heredoc. */
function withoutHeredocBodies(command: string): string {
  const kept: string[] = [];
  let terminator: string | undefined;

  for (const line of command.split("\n")) {
    if (terminator !== undefined) {
      if (line.trim() === terminator) {
        terminator = undefined;
      }
      continue;
    }
    kept.push(line);
    terminator = /(?<!<)<<(?!<)-?\s*(['"]?)(\w+)\1/.exec(line)?.[2];
  }

  return kept.join("\n");
}

/**
 * Splits a command line into simple commands, each a list of words. Separators inside quotes
 * stay in their word, so `echo "a; gh pr create"` is one command. This is not a full shell
 * parser: it does not expand variables, aliases or `bash -c` strings.
 */
function splitCommands(command: string): string[][] {
  const commands: string[][] = [];
  let words: string[] = [];
  let word: string | undefined;
  let quote: string | undefined;

  const endWord = (): void => {
    if (word !== undefined) {
      words.push(word);
      word = undefined;
    }
  };
  const endCommand = (): void => {
    endWord();
    if (words.length > 0) {
      commands.push(words);
      words = [];
    }
  };

  for (let index = 0; index < command.length; index += 1) {
    const char = command.charAt(index);
    if (quote !== undefined) {
      if (char === quote) {
        quote = undefined;
      } else {
        word = (word ?? "") + char;
      }
    } else if (char === "'" || char === '"') {
      quote = char;
      word = word ?? "";
    } else if (char === "\\") {
      index += 1;
      word = (word ?? "") + command.charAt(index);
    } else if (" \t".includes(char)) {
      endWord();
    } else if ("\n;|&()`".includes(char)) {
      endCommand();
    } else {
      word = (word ?? "") + char;
    }
  }
  endCommand();

  return commands;
}

function withoutAssignments(words: string[]): string[] {
  const firstCommandWord = words.findIndex((word) => !/^[A-Za-z_]\w*=/.test(word));

  return firstCommandWord === -1 ? [] : words.slice(firstCommandWord);
}

function asksForHelp(words: string[]): boolean {
  return words.includes("--help") || words.includes("-h");
}

export function decide({ command, scope, record, currentId }: DecideInput): Verdict {
  const raise = findPrRaise(command);
  if (raise === undefined || scope.kind === "skip") {
    return { allow: true };
  }
  if (record !== undefined && record === currentId) {
    return { allow: true };
  }

  return {
    allow: false,
    reason: `Blocked \`${raise.join(" ")}\`: no passing mutation run for this branch's committed changes. Run \`pnpm stryker:changed\` (it must pass with the changes committed), then raise the PR.`,
  };
}

/** The hook's stdout: a deny for a blocked raise, nothing to allow. */
export function hookOutput(verdict: Verdict): string | undefined {
  if (verdict.allow) {
    return undefined;
  }

  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: verdict.reason,
    },
  });
}
