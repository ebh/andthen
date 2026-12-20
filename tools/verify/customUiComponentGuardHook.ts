import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

import { z } from "zod";

// The logic of the PreToolUse hook in `customUiComponentGuard.ts`, which loads this module so that
// a failure to load it is caught there. The hook challenges a Write or Edit that would create a
// custom UI component or change what allows one, and a shell command that mentions the folder or
// the guard and can write. Editing an existing component is not guarded.
export type Decision = { kind: "ask" | "deny"; reason: string };

export type HookInput = {
  toolName: string;
  filePath: string | undefined;
  /** The shell command of a Bash call. */
  command: string | undefined;
  cwd: string;
  /** Present only when a sub-agent made the call. */
  isSubAgent: boolean;
};

const FOLDER = "src/ui/ui-components/custom";
const ALLOW_LIST = `${FOLDER}/allowed.json`;
// Everything that can switch the guard off: the hook, its settings entry and the tests that catch
// a component the hook missed. Lower case, because paths are compared without regard to case.
const GUARD_FILES = new Set(
  [
    ALLOW_LIST,
    `${FOLDER}/allowed.test.ts`,
    ".claude/settings.json",
    "tools/verify/customUiComponentGuard.ts",
    "tools/verify/customUiComponentGuard.test.ts",
    "tools/verify/customUiComponentGuardHook.ts",
    "tools/verify/customUiComponentGuardHook.test.ts",
  ].map((path) => path.toLowerCase()),
);
const SHELL_TARGET = /ui-components\/custom|customUiComponentGuard/i;

const WRITING_COMMANDS = new Set([
  "cp",
  "mv",
  "rm",
  "rmdir",
  "tee",
  "touch",
  "install",
  "ln",
  "rsync",
  "dd",
  "truncate",
  "mkdir",
  "chmod",
  // These run text or files the check cannot read, so they count as writing.
  "eval",
  "exec",
  "source",
  ".",
  "xargs",
]);
const GIT_WRITING_SUBCOMMANDS = new Set([
  "checkout",
  "restore",
  "apply",
  "am",
  "rebase",
  "reset",
  "clean",
  "rm",
  "mv",
  "commit",
  "merge",
  "cherry-pick",
  "revert",
  "stash",
  "switch",
]);
const GIT_OPTIONS_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree"]);
// Words that run the command after them.
const WRAPPERS = new Set(["sudo", "command", "env", "time", "nohup", "builtin", "!"]);
const SHELL_KEYWORDS = new Set(["do", "then", "else", "elif", "if", "while", "until"]);
const ENV_ASSIGNMENT = /^[A-Za-z_]\w*=/;
// A flag after which a command edits a file in place, runs code from its arguments or deletes.
const IN_PLACE_FLAG = /^(--in-place|-[a-zA-Z]*i)/;
const CODE_STRING_FLAG = /^-[a-zA-Z]*c$/;
const WRITING_FLAGS = new Map<string, RegExp>([
  ["sed", IN_PLACE_FLAG],
  ["perl", /^(--in-place|-[a-zA-Z]*[ie])/],
  ["ruby", /^-[a-zA-Z]*e$/],
  ["node", /^(--eval|--print|-[a-zA-Z]*[ep]$)/],
  ["python", CODE_STRING_FLAG],
  ["python3", CODE_STRING_FLAG],
  ["bash", CODE_STRING_FLAG],
  ["sh", CODE_STRING_FLAG],
  ["zsh", CODE_STRING_FLAG],
  ["find", /^-(delete|exec|execdir|ok|okdir|fprint\w*)$/],
]);

const hookInputSchema = z.object({
  tool_name: z.string(),
  tool_input: z
    .object({ file_path: z.string().optional(), command: z.string().optional() })
    .optional(),
  agent_id: z.string().optional(),
  cwd: z.string(),
});

/** Decides on the hook's stdin text. Throws when the input or git is not what it expects. */
export function evaluateStdin(text: string): Decision | undefined {
  const input = parseHookInput(text);
  if (input.toolName === "Bash") {
    // A shell command can write a file in ways no path check sees, so a mention of a guarded path
    // is challenged unless the command only reads.
    return input.command !== undefined &&
      SHELL_TARGET.test(input.command) &&
      canWrite(input.command)
      ? challenge(input.isSubAgent)
      : undefined;
  }
  if (input.toolName !== "Write" && input.toolName !== "Edit") {
    return undefined;
  }
  if (input.filePath === undefined) {
    throw new Error(`${input.toolName} input has no file_path`);
  }

  const absolute = realpathOfExisting(resolve(input.cwd, input.filePath));
  // The repo is the file's own, not the session's: a path into another checkout is guarded too.
  const topLevel = repoRootOf(absolute);
  if (topLevel === undefined) {
    return undefined;
  }

  const repoPath = relative(topLevel, absolute).split("\\").join("/");
  if (repoPath.startsWith("..") || isAbsolute(repoPath)) {
    return undefined;
  }

  return isGuarded(repoPath, existsSync(absolute)) ? challenge(input.isSubAgent) : undefined;
}

/**
 * Whether a shell command can write a file. Anything it cannot read with certainty counts as
 * writing: a command substitution, an unknown variable as the command, and the words in
 * `WRITING_COMMANDS` that run other code.
 */
export function canWrite(command: string): boolean {
  // A redirection to a file descriptor or to /dev/null writes nothing that matters.
  const withoutHarmlessRedirects = command.replace(/\d*>&[\d-]|&?\d*>>?\s*\/dev\/null/g, "");
  if (withoutHarmlessRedirects.includes(">") || /\$\(|`/.test(withoutHarmlessRedirects)) {
    return true;
  }

  return withoutHarmlessRedirects.split(/&&|\|\||[;|&\n]/).some(segmentCanWrite);
}

/** Reads the hook's stdin JSON. Throws on empty or invalid input. */
export function parseHookInput(text: string): HookInput {
  const input = hookInputSchema.parse(JSON.parse(text));

  return {
    toolName: input.tool_name,
    filePath: input.tool_input?.file_path,
    command: input.tool_input?.command,
    cwd: input.cwd,
    isSubAgent: input.agent_id !== undefined,
  };
}

/** Whether a path, relative to the repo root, is one the guard challenges. */
export function isGuarded(repoPath: string, exists: boolean): boolean {
  const path = repoPath.toLowerCase();
  if (GUARD_FILES.has(path)) {
    return true;
  }

  // A test beside a component is not a component; `allowed.test.ts` is guarded above.
  return path.startsWith(`${FOLDER}/`) && !/\.test\.tsx?$/.test(path) && !exists;
}

export function challenge(isSubAgent: boolean): Decision {
  const reason = [
    "This creates a custom UI component, or changes what allows one.",
    "The rule is to use stock components (Tamagui, @expo/ui, React Native).",
    "A wrapper that only renames, fixes a default, picks a variant or bundles stock components is also custom.",
    "A custom component is allowed only when no stock component can do the job, shown by reading the library source: name the stock components you tried, the exact prop or behaviour missing, and the library file and line.",
    "A pale focus ring, low contrast or a different look is a theme matter or a library bug to file as an issue, not a reason.",
    "If you cannot show that, use the stock component.",
    "If you can, stop and give the owner that evidence; the owner approves, and the new file needs an entry in allowed.json with the reason.",
  ].join(" ");

  return isSubAgent
    ? {
        kind: "deny",
        reason: `${reason} A sub-agent cannot ask the owner: report the need to the agent that started you instead.`,
      }
    : { kind: "ask", reason };
}

/** The hook's stdout: a PreToolUse decision, or nothing to let the call through. */
export function hookOutput(decision: Decision | undefined): string | undefined {
  if (decision === undefined) {
    return undefined;
  }

  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: decision.kind,
      permissionDecisionReason: decision.reason,
    },
  });
}

function segmentCanWrite(segment: string): boolean {
  const [first, ...rest] = commandWords(segment);
  if (first === undefined) {
    return false;
  }

  const command = basename(first);
  if (command.startsWith("$") || WRITING_COMMANDS.has(command)) {
    return true;
  }
  if (command === "git") {
    return gitCanWrite(rest);
  }

  const writingFlag = WRITING_FLAGS.get(command);

  return writingFlag !== undefined && rest.some((word) => writingFlag.test(word));
}

/** The words of a segment from its command on, without env assignments, wrappers and quotes. */
function commandWords(segment: string): string[] {
  const words = segment
    .split(/\s+/)
    .map((word) => word.replace(/^[({"']+|[)}"']+$/g, ""))
    .filter((word) => word !== "");

  let start = 0;
  let afterWrapper = false;
  for (const word of words) {
    if (WRAPPERS.has(word)) {
      afterWrapper = true;
    } else if (
      !ENV_ASSIGNMENT.test(word) &&
      !SHELL_KEYWORDS.has(word) &&
      !(afterWrapper && word.startsWith("-"))
    ) {
      break;
    }
    start += 1;
  }

  return words.slice(start);
}

function gitCanWrite(args: string[]): boolean {
  let index = 0;
  while (args[index]?.startsWith("-")) {
    index += GIT_OPTIONS_WITH_VALUE.has(args[index] ?? "") ? 2 : 1;
  }
  const subcommand = args[index];

  return subcommand !== undefined && GIT_WRITING_SUBCOMMANDS.has(subcommand);
}

/** The nearest directory above a path that holds `.git`: a checkout, or a worktree of one. */
function repoRootOf(path: string): string | undefined {
  let directory = dirname(path);
  while (!existsSync(join(directory, ".git"))) {
    const parent = dirname(directory);
    if (parent === directory) {
      return undefined;
    }
    directory = parent;
  }

  return directory;
}

/**
 * Resolves symlinks in the part of a path that exists, so `/var` and `/private/var` compare equal.
 * The native call also gives the real letter case, which the macOS file system hides.
 */
function realpathOfExisting(path: string): string {
  if (existsSync(path)) {
    return realpathSync.native(path);
  }
  const parent = dirname(path);
  if (parent === path) {
    return path;
  }

  return join(realpathOfExisting(parent), basename(path));
}
