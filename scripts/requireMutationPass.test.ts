import { describe, expect, it } from "vitest";
import { z } from "zod";

import { denyOnLoadFailure, mightRaiseAPr } from "./requireMutationPass.ts";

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

  it("denies a stack link", () => {
    const stdin = JSON.stringify({ tool_input: { command: "gh stack link a b" } });

    expect(denyOnLoadFailure(stdin, "boom")).toContain("failed: boom");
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

describe("mightRaiseAPr", () => {
  it.each([
    raise,
    JSON.stringify({ tool_input: { command: "gh stack submit --auto" } }),
    JSON.stringify({ tool_input: { command: "gh stack link a b" } }),
    JSON.stringify({ tool_input: { command: "gh pr\tcreate" } }),
    "gh pr create",
  ])("is true for %j, so the hook logic is loaded", (stdin) => {
    expect(mightRaiseAPr(stdin)).toBe(true);
  });

  it.each([
    JSON.stringify({ tool_input: { command: "ls" }, cwd: "/repo" }),
    JSON.stringify({ tool_input: { command: "pnpm install" }, cwd: "/repo" }),
    JSON.stringify({ tool_input: { command: "gh pr view 1" }, cwd: "/repo" }),
    "",
  ])("is false for %j, so nothing is loaded", (stdin) => {
    expect(mightRaiseAPr(stdin)).toBe(false);
  });
});
