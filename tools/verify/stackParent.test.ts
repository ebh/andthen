import { describe, expect, it } from "vitest";

import { stackPositionIn } from "./stackParent.ts";

const raised = {
  pullRequest: { number: 1, id: "PR_kwDOabc", url: "https://github.com/o/r/pull/1" },
};

const mergedPr = { pullRequest: { ...raised.pullRequest, merged: true } };

function stackFile(branches: Array<Record<string, unknown>>): string {
  return JSON.stringify({ stacks: [{ trunk: { branch: "main" }, branches }] });
}

function everythingLive(): boolean {
  return true;
}

describe("stackPositionIn", () => {
  const file = stackFile([
    { branch: "one", ...raised },
    { branch: "two", ...raised },
    { branch: "three" },
    { branch: "four" },
  ]);

  it.each([
    ["one", "main"],
    ["two", "one"],
    ["three", "two"],
  ])("the parent of %s is %s", (branch, parent) => {
    expect(stackPositionIn(file, branch, everythingLive)?.parent).toBe(parent);
  });

  it("has no parent when a branch below has no PR yet, because submit would raise it unchecked", () => {
    expect(stackPositionIn(file, "four", everythingLive)?.parent).toBeUndefined();
  });

  it("reads a null pull request as no PR", () => {
    const nullPr = stackFile([{ branch: "a", pullRequest: null }, { branch: "b" }]);

    expect(stackPositionIn(nullPr, "b", everythingLive)?.parent).toBeUndefined();
  });

  it.each([
    ["true", true],
    ["an empty object", {}],
    ["a number only", { number: 1 }],
    ["a string number", { number: "1", id: "PR_x", url: "u" }],
    ["a string", "pull/1"],
    ["zero", 0],
  ])("reads %s as no PR, because it is not gh-stack's shape", (_name, pullRequest) => {
    const stack = stackFile([{ branch: "a", pullRequest }, { branch: "b" }]);

    expect(stackPositionIn(stack, "b", everythingLive)?.parent).toBeUndefined();
    expect(stackPositionIn(stack, "a", everythingLive)?.unraisedAbove).toEqual(["b"]);
  });

  it("lists the branches above that have no PR", () => {
    expect(stackPositionIn(file, "one", everythingLive)?.unraisedAbove).toEqual(["three", "four"]);
    expect(stackPositionIn(file, "three", everythingLive)?.unraisedAbove).toEqual(["four"]);
    expect(stackPositionIn(file, "four", everythingLive)?.unraisedAbove).toEqual([]);
  });

  it("lists a branch above whose pull request is null", () => {
    const nullAbove = stackFile([
      { branch: "a", ...raised },
      { branch: "b", pullRequest: null },
    ]);

    expect(stackPositionIn(nullAbove, "a", everythingLive)?.unraisedAbove).toEqual(["b"]);
  });

  it("skips a lower branch that is merged or gone, and takes the next one down", () => {
    const merged = stackFile([
      { branch: "a", ...raised },
      { branch: "b" },
      { branch: "c", ...raised },
    ]);

    expect(stackPositionIn(merged, "c", (name) => name !== "b")?.parent).toBe("a");
  });

  it("takes the trunk when every lower branch is merged", () => {
    const merged = stackFile([
      { branch: "a", ...raised },
      { branch: "b", ...raised },
    ]);

    expect(stackPositionIn(merged, "b", (name) => name !== "a")?.parent).toBe("main");
  });

  it("ignores a merged branch above, and one without a PR below that is merged", () => {
    const stack = stackFile([{ branch: "a" }, { branch: "b", ...raised }, { branch: "c" }]);

    expect(stackPositionIn(stack, "b", (name) => name === "b")).toEqual({
      parent: "main",
      unraisedAbove: [],
      ambiguous: false,
    });
  });

  // A squash or rebase merge leaves the branch outside the history of `main`, so git still calls it live.
  it("skips lower branches whose PR has merged, though git still calls them live", () => {
    const bottomMerged = stackFile([
      { branch: "a", ...mergedPr },
      { branch: "b", ...raised },
      { branch: "c" },
    ]);
    const bothMerged = stackFile([
      { branch: "a", ...mergedPr },
      { branch: "b", ...mergedPr },
      { branch: "c" },
    ]);

    expect(stackPositionIn(bottomMerged, "b", everythingLive)?.parent).toBe("main");
    expect(stackPositionIn(bottomMerged, "c", everythingLive)?.parent).toBe("b");
    expect(stackPositionIn(bothMerged, "c", everythingLive)?.parent).toBe("main");
  });

  it("does not take a merged mark that is not gh-stack's shape for a merge", () => {
    const stack = stackFile([
      { branch: "a", pullRequest: { ...raised.pullRequest, merged: "yes" } },
      { branch: "b" },
    ]);

    expect(stackPositionIn(stack, "b", everythingLive)?.parent).toBeUndefined();
  });

  it("marks a branch in two stacks as ambiguous, with no parent", () => {
    const twice = JSON.stringify({
      stacks: [
        { trunk: { branch: "main" }, branches: [{ branch: "shared" }] },
        { trunk: { branch: "main" }, branches: [{ branch: "shared" }] },
      ],
    });

    expect(stackPositionIn(twice, "shared", everythingLive)).toEqual({
      parent: undefined,
      unraisedAbove: [],
      ambiguous: true,
    });
  });

  it("is not ambiguous for a branch in one stack", () => {
    expect(stackPositionIn(file, "two", everythingLive)?.ambiguous).toBe(false);
  });

  it("knows nothing about a branch in no stack", () => {
    expect(stackPositionIn(file, "unknown", everythingLive)).toBeUndefined();
  });

  it("throws on a file it cannot read, which the hook turns into a deny", () => {
    expect(() => stackPositionIn("{}", "one", everythingLive)).toThrow(/./);
  });
});
