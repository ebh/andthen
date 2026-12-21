import { describe, expect, it } from "vitest";

import {
  type FileChange,
  type ScopeInput,
  strykerArguments,
  strykerScope,
} from "./strykerScope.ts";

const mutate = [
  "src/shared/**/*.ts",
  "src/ui/**/*.ts",
  "src/ui/**/*.tsx",
  "!src/**/*.test.ts",
  "!src/**/*.test.tsx",
  "!src/worker/index.ts",
];

function scopeOf(
  changes: FileChange[],
  overrides: Partial<ScopeInput> & { existing?: string[] } = {},
) {
  const { existing = [], ...rest } = overrides;
  return strykerScope({
    changes,
    mutate,
    plugins: ["@stryker-mutator/vitest-runner", "./scripts/strykerStylePropIgnorer.ts"],
    baseDependencies: { vitest: "4.0.0", zod: "4.0.0" },
    currentDependencies: { vitest: "4.0.0", zod: "4.0.0" },
    exists: (path) => existing.includes(path),
    changesOnlyImportSpecifiers: () => false,
    ...rest,
  });
}

describe("a branch that changes source files", () => {
  it("mutates an added or modified file the config includes", () => {
    expect(scopeOf([{ status: "M", path: "src/shared/turnOrder.ts" }])).toEqual({
      kind: "files",
      files: ["src/shared/turnOrder.ts"],
    });
  });

  it("mutates a nested file and a tsx file", () => {
    const scope = scopeOf([
      { status: "A", path: "src/shared/deep/er/rule.ts" },
      { status: "A", path: "src/ui/Card.tsx" },
    ]);

    expect(scope).toEqual({
      kind: "files",
      files: ["src/shared/deep/er/rule.ts", "src/ui/Card.tsx"],
    });
  });

  it("leaves out a file the config excludes", () => {
    expect(scopeOf([{ status: "M", path: "src/worker/index.ts" }])).toEqual({ kind: "skip" });
  });

  it("keeps only the included files of a mixed change", () => {
    const scope = scopeOf([
      { status: "M", path: "src/worker/index.ts" },
      { status: "M", path: "src/shared/a.ts" },
      { status: "A", path: "src/shared/a.test.ts" },
    ]);

    expect(scope).toEqual({ kind: "files", files: ["src/shared/a.ts"] });
  });

  it("lists files sorted and without duplicates", () => {
    const scope = scopeOf(
      [
        { status: "M", path: "src/shared/b.ts" },
        { status: "M", path: "src/shared/a.ts" },
        { status: "M", path: "src/shared/a.test.ts" },
      ],
      { existing: ["src/shared/a.ts"] },
    );

    expect(scope).toEqual({ kind: "files", files: ["src/shared/a.ts", "src/shared/b.ts"] });
  });

  it("ignores a deleted source file", () => {
    expect(scopeOf([{ status: "D", path: "src/shared/gone.ts" }])).toEqual({ kind: "skip" });
  });
});

describe("a branch that changes tests", () => {
  it("mutates the source beside a changed test", () => {
    const scope = scopeOf([{ status: "M", path: "src/shared/rule.test.ts" }], {
      existing: ["src/shared/rule.ts"],
    });

    expect(scope).toEqual({ kind: "files", files: ["src/shared/rule.ts"] });
  });

  it("mutates the source beside a deleted test", () => {
    const scope = scopeOf([{ status: "D", path: "src/shared/rule.test.ts" }], {
      existing: ["src/shared/rule.ts"],
    });

    expect(scope).toEqual({ kind: "files", files: ["src/shared/rule.ts"] });
  });

  it("falls back to a tsx source beside a tsx test", () => {
    const scope = scopeOf([{ status: "M", path: "src/ui/Card.test.tsx" }], {
      existing: ["src/ui/Card.tsx"],
    });

    expect(scope).toEqual({ kind: "files", files: ["src/ui/Card.tsx"] });
  });

  it("prefers the ts source when both exist", () => {
    const scope = scopeOf([{ status: "M", path: "src/ui/Card.test.ts" }], {
      existing: ["src/ui/Card.ts", "src/ui/Card.tsx"],
    });

    expect(scope).toEqual({ kind: "files", files: ["src/ui/Card.ts"] });
  });

  it("maps foo.integration.test.ts to foo.ts", () => {
    const scope = scopeOf([{ status: "M", path: "src/shared/foo.integration.test.ts" }], {
      existing: ["src/shared/foo.ts"],
    });

    expect(scope).toEqual({ kind: "files", files: ["src/shared/foo.ts"] });
  });

  it("ignores a test with no source beside it", () => {
    expect(scopeOf([{ status: "M", path: "test/stories.test.ts" }])).toEqual({ kind: "skip" });
  });

  it("drops a sibling the config excludes", () => {
    const scope = scopeOf([{ status: "M", path: "src/worker/index.test.ts" }], {
      existing: ["src/worker/index.ts"],
    });

    expect(scope).toEqual({ kind: "skip" });
  });
});

describe("a branch that changes the mutation setup", () => {
  it("runs everything when stryker.config.json changes", () => {
    const scope = scopeOf([{ status: "M", path: "stryker.config.json" }]);

    expect(scope).toEqual({ kind: "full", reason: "stryker.config.json changed" });
  });

  it.each(["vitest.config.ts", "vitest.workspace.ts"])(
    "runs everything when %s changes",
    (path) => {
      expect(scopeOf([{ status: "M", path }])).toEqual({ kind: "full", reason: `${path} changed` });
    },
  );

  it("does not treat a nested vitest file as the root config", () => {
    expect(scopeOf([{ status: "M", path: "src/vitest.config.ts" }])).toEqual({ kind: "skip" });
  });

  it("runs everything when the vitest version changes", () => {
    const scope = scopeOf([{ status: "M", path: "package.json" }], {
      currentDependencies: { vitest: "4.1.0", zod: "4.0.0" },
    });

    expect(scope).toEqual({ kind: "full", reason: "the version of vitest changed" });
  });

  it("runs everything when a Stryker package changes version", () => {
    const scope = scopeOf([], {
      baseDependencies: { "@stryker-mutator/core": "9.0.0" },
      currentDependencies: { "@stryker-mutator/core": "9.1.0" },
    });

    expect(scope).toEqual({
      kind: "full",
      reason: "the version of @stryker-mutator/core changed",
    });
  });

  it("runs everything when a Vitest package changes version", () => {
    const scope = scopeOf([], {
      baseDependencies: { "@vitest/coverage-v8": "4.0.0" },
      currentDependencies: { "@vitest/coverage-v8": "4.1.0" },
    });

    expect(scope).toEqual({
      kind: "full",
      reason: "the version of @vitest/coverage-v8 changed",
    });
  });

  it("runs everything when a local Stryker plugin changes", () => {
    const scope = scopeOf([{ status: "M", path: "scripts/strykerStylePropIgnorer.ts" }]);

    expect(scope).toEqual({
      kind: "full",
      reason: "scripts/strykerStylePropIgnorer.ts changed",
    });
  });

  it("does not treat a package plugin entry as a file path", () => {
    const scope = scopeOf([{ status: "M", path: "@stryker-mutator/vitest-runner" }]);

    expect(scope).toEqual({ kind: "skip" });
  });

  it("runs everything when a Stryker package is added", () => {
    const scope = scopeOf([], {
      baseDependencies: {},
      currentDependencies: { "@stryker-mutator/vitest-runner": "9.0.0" },
    });

    expect(scope.kind).toBe("full");
  });

  it("runs everything when vitest is removed", () => {
    const scope = scopeOf([], { baseDependencies: { vitest: "4.0.0" }, currentDependencies: {} });

    expect(scope.kind).toBe("full");
  });

  it("ignores an unrelated dependency bump", () => {
    const scope = scopeOf([{ status: "M", path: "package.json" }], {
      currentDependencies: { vitest: "4.0.0", zod: "4.1.0" },
    });

    expect(scope).toEqual({ kind: "skip" });
  });
});

describe("a branch with nothing to mutate", () => {
  it("skips a docs-only change", () => {
    const scope = scopeOf([
      { status: "M", path: "CLAUDE.md" },
      { status: "A", path: "docs/new.md" },
    ]);

    expect(scope).toEqual({ kind: "skip" });
  });
});

describe("a branch that moves files", () => {
  const moved: FileChange = { status: "R", from: "src/shared/a.ts", path: "src/shared/deep/a.ts" };

  it("skips a pure move", () => {
    expect(scopeOf([moved], { changesOnlyImportSpecifiers: () => true })).toEqual({
      kind: "skip",
    });
  });

  it("mutates a moved file that has other edits", () => {
    expect(scopeOf([moved], { changesOnlyImportSpecifiers: () => false })).toEqual({
      kind: "files",
      files: ["src/shared/deep/a.ts"],
    });
  });

  it("skips a modified file whose only edits are import specifiers", () => {
    const edited: FileChange = { status: "M", path: "src/shared/b.ts" };

    expect(scopeOf([edited], { changesOnlyImportSpecifiers: () => true })).toEqual({
      kind: "skip",
    });
  });

  it("mutates a file moved in from outside the mutated set, because it is new to it", () => {
    const fromOutside: FileChange = { status: "R", from: "scripts/a.ts", path: "src/shared/a.ts" };

    expect(scopeOf([fromOutside], { changesOnlyImportSpecifiers: () => true })).toEqual({
      kind: "files",
      files: ["src/shared/a.ts"],
    });
  });

  it("skips a pure move of a test file, and mutates the source of one with edits", () => {
    const testMoved: FileChange = {
      status: "R",
      from: "src/shared/a.test.ts",
      path: "src/shared/deep/a.test.ts",
    };
    const existing = ["src/shared/deep/a.ts"];

    expect(scopeOf([testMoved], { changesOnlyImportSpecifiers: () => true, existing })).toEqual({
      kind: "skip",
    });
    expect(scopeOf([testMoved], { changesOnlyImportSpecifiers: () => false, existing })).toEqual({
      kind: "files",
      files: ["src/shared/deep/a.ts"],
    });
  });

  it("mutates the old source of a renamed test that has edits, as well as the new one", () => {
    const renamedTest: FileChange = {
      status: "R",
      from: "src/shared/turnOrder.test.ts",
      path: "src/shared/skip.test.ts",
    };
    const existing = ["src/shared/turnOrder.ts", "src/shared/skip.ts"];

    expect(scopeOf([renamedTest], { existing })).toEqual({
      kind: "files",
      files: ["src/shared/skip.ts", "src/shared/turnOrder.ts"],
    });
  });

  it("mutates only the sources that still exist for a renamed test", () => {
    const renamedTest: FileChange = {
      status: "R",
      from: "src/shared/turnOrder.test.ts",
      path: "src/shared/other.test.ts",
    };

    expect(scopeOf([renamedTest], { existing: ["src/shared/turnOrder.ts"] })).toEqual({
      kind: "files",
      files: ["src/shared/turnOrder.ts"],
    });
  });

  it.each([
    ["a lock file", { status: "M", path: "pnpm-lock.yaml" }],
    ["a Markdown file", { status: "M", path: "docs/a.md" }],
    ["a source file that is not mutated", { status: "M", path: "src/worker/index.ts" }],
    ["a renamed file of that kind", { status: "R", from: "docs/a.md", path: "docs/b.md" }],
  ] as const)("never reads %s", (_name, change) => {
    const scope = scopeOf([change], {
      changesOnlyImportSpecifiers: () => {
        throw new Error("read a file that cannot be mutated");
      },
    });

    expect(scope.kind).not.toBe("full");
  });

  it("reads a mutated source file and a test file", () => {
    const asked: string[] = [];
    const record = (change: FileChange): boolean => {
      asked.push(change.path);
      return false;
    };

    scopeOf(
      [
        { status: "M", path: "src/shared/a.ts" },
        { status: "M", path: "src/shared/a.test.ts" },
      ],
      { changesOnlyImportSpecifiers: record },
    );

    expect(asked).toEqual(["src/shared/a.ts", "src/shared/a.test.ts"]);
  });

  it("asks the check about the change it is deciding", () => {
    const asked: FileChange[] = [];
    scopeOf([moved], {
      changesOnlyImportSpecifiers: (change) => {
        asked.push(change);
        return true;
      },
    });

    expect(asked).toEqual([moved]);
  });

  it.each([
    ["the Stryker config", "stryker.config.json"],
    ["the Vitest config", "vitest.config.ts"],
    ["a local plugin", "scripts/strykerStylePropIgnorer.ts"],
  ])("still runs everything when %s is moved away or edited only in imports", (_name, path) => {
    const allSpecifiersOnly = { changesOnlyImportSpecifiers: () => true };

    expect(scopeOf([{ status: "M", path }], allSpecifiersOnly).kind).toBe("full");
    expect(
      scopeOf([{ status: "R", from: path, path: `moved/${path}` }], allSpecifiersOnly).kind,
    ).toBe("full");
    expect(scopeOf([{ status: "R", from: `old/${path}`, path }], allSpecifiersOnly).kind).toBe(
      "full",
    );
  });
});

describe("the arguments for a Stryker run", () => {
  it("runs a full scope with the configured settings and incremental file", () => {
    expect(
      strykerArguments(
        { kind: "full", reason: "stryker.config.json changed" },
        "/scratch/inc.json",
      ),
    ).toEqual(["stryker"]);
  });

  it("mutates only the scoped files, against a fresh incremental file", () => {
    expect(
      strykerArguments(
        { kind: "files", files: ["src/shared/a.ts", "src/ui/b.tsx"] },
        "/scratch/inc.json",
      ),
    ).toEqual([
      "stryker",
      "--mutate",
      "src/shared/a.ts,src/ui/b.tsx",
      "--incrementalFile",
      "/scratch/inc.json",
    ]);
  });
});
