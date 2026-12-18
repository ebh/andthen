import { z } from "zod";

import {
  baseRefFor,
  currentBranch,
  gatherScopeInput,
  mergeBase,
  topLevelOf,
} from "./branchChanges.ts";
import { patchId, readPassRecord } from "./mutationPassRecord.ts";
import type { PassRecord } from "./mutationPassRecord.ts";
import { TRUNK_BRANCH, stackPositionOfCurrentBranch } from "./stackParent.ts";
import { strykerScope } from "./strykerScope.ts";
import type { Scope } from "./strykerScope.ts";

// The logic of the PR hook in `requireMutationPass.ts`, which loads this module so that a failure
// to load it (such as a missing `node_modules`) is caught there. The hook denies `gh pr create`,
// `gh stack submit` and `gh stack link` until `pnpm stryker:changed` has passed on the branch's committed changes.
export type Verdict = { allow: true } | { allow: false; reason: string };

export type HookInput = { command: string | undefined; cwd: string };

export type DecideInput = {
  command: string;
  scope: Scope;
  record: PassRecord | undefined;
  /** The patch-id of the branch's committed changes now, against the base the PR targets. */
  currentId: string;
  targetBranch: string;
  /** The ref the diff was taken against, which `pnpm stryker:changed --base` must be given. */
  baseRef: string;
};

const hookInputSchema = z.object({
  tool_input: z.object({ command: z.string().optional() }),
  cwd: z.string(),
});

/** Decides on the hook's stdin text. Throws when the input or git is not what it expects. */
export function evaluateStdin(text: string): Verdict {
  const { command, cwd } = parseHookInput(text);
  const raiseWords = command === undefined ? undefined : findRaiseWords(command);
  if (command === undefined || raiseWords === undefined) {
    return { allow: true };
  }

  const raise = raiseWords.slice(0, 3).join(" ");
  if (raiseWords[1] === "stack" && raiseWords[2] === "link") {
    return denyLink();
  }

  const topLevel = topLevelOf(cwd);
  const head = explicitOption(raiseWords, { long: "--head", short: "H" });
  if (head !== undefined && head.split(":").pop() !== currentBranch(topLevel)) {
    return denyOtherHead(head);
  }

  const position = raiseWords[1] === "stack" ? stackPositionOfCurrentBranch(topLevel) : undefined;
  if (position?.ambiguous === true) {
    return denyAmbiguousStack(raise);
  }
  if (position !== undefined && position.unraisedAbove.length > 0) {
    return denyUnraisedAbove(raise, position.unraisedAbove);
  }

  const targetBranch = targetBranchOf(raiseWords, () => position?.parent);
  const baseRef = baseRefFor(topLevel, targetBranch);
  const base = mergeBase(topLevel, baseRef);
  const scope = strykerScope(gatherScopeInput(topLevel, base, { committedOnly: true }));

  return decide({
    command,
    scope,
    record: readPassRecord(topLevel),
    currentId: patchId(topLevel, base),
    targetBranch,
    baseRef,
  });
}

function denyUnraisedAbove(raise: string, branches: string[]): Verdict {
  const verb = branches.length === 1 ? "has" : "have";

  return {
    allow: false,
    reason: `Blocked \`${raise}\`: it would raise ${branches.join(", ")}, which ${verb} no PR and no mutation check. Run the check and submit from the top branch of the stack, or raise each branch with its own \`gh pr create --base\`.`,
  };
}

function denyLink(): Verdict {
  return {
    allow: false,
    reason:
      "Blocked `gh stack link`: it pushes and opens PRs for the branches it names, which no mutation check covers. Raise with `gh stack submit` or `gh pr create --base <parent>` from the branch itself.",
  };
}

function denyOtherHead(head: string): Verdict {
  return {
    allow: false,
    reason: `Blocked \`gh pr create --head ${head}\`: the mutation check covers only the checked-out branch. Run the check and raise the PR from that branch.`,
  };
}

function denyAmbiguousStack(raise: string): Verdict {
  return {
    allow: false,
    reason: `Blocked \`${raise}\`: this branch is in more than one stack, so the branches \`${raise}\` would raise are unknown. Raise each branch with its own \`gh pr create --base\`.`,
  };
}

/**
 * The branch a PR raise targets. `gh pr create` targets `--base`/`-B`, else the default branch.
 * `gh stack submit` targets the branch below the current one in its stack. When that is unknown,
 * `main`, which makes the stricter check: a stacked branch's diff against `main` holds its parents'
 * changes too.
 */
export function targetBranchOf(
  raiseWords: string[],
  stackParent: () => string | undefined,
): string {
  const [, group] = raiseWords;
  if (group === "stack") {
    return stackParent() ?? TRUNK_BRANCH;
  }

  return explicitOption(raiseWords, { long: "--base", short: "B" }) ?? TRUNK_BRANCH;
}

function explicitOption(
  words: string[],
  { long, short }: { long: string; short: string },
): string | undefined {
  let value: string | undefined;
  for (const [index, word] of words.entries()) {
    value = optionValue(word, words[index + 1], { long, short }) ?? value;
  }

  return value === "" ? undefined : value;
}

function optionValue(
  word: string,
  next: string | undefined,
  { long, short }: { long: string; short: string },
): string | undefined {
  if (word === long || new RegExp(`^-[A-Za-z]*${short}$`).test(word)) {
    return next ?? "";
  }
  if (word.startsWith(`${long}=`)) {
    return word.slice(long.length + 1);
  }
  if (word.startsWith(`-${short}`)) {
    return word.slice(2).replace(/^=/, "");
  }

  return undefined;
}

/** Reads the hook's stdin JSON. Throws on empty or invalid input. */
export function parseHookInput(text: string): HookInput {
  const input = hookInputSchema.parse(JSON.parse(text));

  return { command: input.tool_input.command, cwd: input.cwd };
}

/**
 * Returns `gh pr create`, `gh stack submit` or `gh stack link` as words when a command in the line raises a PR.
 * `--help` and `-h` only print usage, so they are not a raise. Not handled: keyword and group
 * forms (`if`, `{ }`), the `time`, `command` and `env` wrappers, and `gh api`.
 */
export function findPrRaise(command: string): string[] | undefined {
  return findRaiseWords(command)?.slice(0, 3);
}

function findRaiseWords(command: string): string[] | undefined {
  for (const words of splitCommands(withoutHeredocBodies(command))) {
    const [path, group, action, ...rest] = withoutAssignments(words);
    const program = path?.split("/").pop();
    const raisesPr =
      program === "gh" &&
      ((group === "pr" && action === "create") ||
        (group === "stack" && (action === "submit" || action === "link")));
    if (raisesPr && !asksForHelp(words)) {
      return [program, group, action, ...rest];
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

export function decide({
  command,
  scope,
  record,
  currentId,
  targetBranch,
  baseRef,
}: DecideInput): Verdict {
  const raise = findPrRaise(command);
  if (raise === undefined || scope.kind === "skip") {
    return { allow: true };
  }
  if (record?.patchId === currentId) {
    return { allow: true };
  }

  const run = `pnpm stryker:changed --base ${baseRef}`;

  return {
    allow: false,
    reason: `Blocked \`${raise.join(" ")}\`: no passing mutation run for this branch's committed changes against ${targetBranch}. Run \`${run}\` (it must pass with the changes committed), then raise the PR.`,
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
