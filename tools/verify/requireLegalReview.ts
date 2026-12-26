#!/usr/bin/env node
import { readFileSync } from "node:fs";

// The PreToolUse hook that blocks a push or a PR raise while the branch holds a legal document or a
// help doc whose exact text has no recorded review. It is a reminder and not a lock: it reads the
// command loosely. It loads the logic inside a try, because a hook that crashes with any exit code
// but 2 lets the command run, and only for input that could push, so a plain command stays fast.
const input = readFileSync(0, "utf8");

// The input is JSON, where a line break before `git` reads as `\ngit`, so no word boundary comes first.
if (/(git|gh)\b/.test(input) && /push|sync|submit|create|new/.test(input)) {
  try {
    const { textsBlocking } = await import("./legalReviewHook.ts");
    const texts = textsBlocking(input);

    if (texts.length > 0) {
      block(
        `no review of the current text of ${texts.join(", ")}. Commit it in a command of its own, then have the \`legal-text-reviewer\` agent review it. The agent runs \`pnpm legal:reviewed <file>...\` when it passes. If the text is a draft that you aren't pushing, commit and push in separate commands.`,
      );
    }
  } catch (error) {
    block(
      `the legal review check failed. Run \`pnpm install\` if packages are missing. ${String(error)}`,
    );
  }
}

function block(reason: string): void {
  console.error(`Blocked: ${reason}`);
  process.exitCode = 2;
}
