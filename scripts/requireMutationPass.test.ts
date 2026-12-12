import { describe, expect, it } from "vitest";
import { z } from "zod";

import { denyOnLoadFailure } from "./requireMutationPass.ts";

const raise = JSON.stringify({ tool_input: { command: "gh pr create --draft" }, cwd: "/repo" });

describe("denyOnLoadFailure", () => {
  it("denies a PR raise with the error text", () => {
    const output = denyOnLoadFailure(raise, new Error("Cannot find package 'zod'"));
    const parsed = z
      .object({ hookSpecificOutput: z.object({}).loose() })
      .parse(JSON.parse(output ?? ""));

    expect(parsed.hookSpecificOutput).toEqual({
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason:
        "Blocked: the mutation-pass check failed: Cannot find package 'zod'",
    });
  });

  it("denies a stack submit, and names a thrown value that is not an Error", () => {
    const stdin = JSON.stringify({ tool_input: { command: "cd x && gh stack submit --auto" } });

    expect(denyOnLoadFailure(stdin, "boom")).toContain("failed: boom");
  });

  it.each([
    JSON.stringify({ tool_input: { command: "pnpm install" }, cwd: "/repo" }),
    JSON.stringify({ tool_input: { command: "gh pr view 1" }, cwd: "/repo" }),
    "",
  ])("allows silently when the input is not a raise: %j", (stdin) => {
    expect(denyOnLoadFailure(stdin, new Error("broken"))).toBeUndefined();
  });
});
