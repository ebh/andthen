import { describe, expect, it } from "vitest";

import { differsOnlyInMovedImports } from "./importSpecifiers.ts";

type Files = {
  beforePath?: string;
  afterPath?: string;
  renames?: Record<string, string>;
  /** Files that exist before and after, besides the ones a rename moves. */
  existing?: string[];
};

const COMMON_FILES = [
  "src/shared/a.ts",
  "src/shared/b.ts",
  "src/shared/c.ts",
  "src/shared/setup.ts",
  "src/shared/taxV1.ts",
  "src/shared/taxV2.ts",
  "src/shared/real.ts",
  "src/shared/other.ts",
  "src/ui/B.tsx",
];

function differs(before: string, after: string, files: Files = {}): boolean {
  const renames = Object.entries(files.renames ?? {});
  const common = [...COMMON_FILES, ...(files.existing ?? [])];
  const existsBefore = new Set([...common, ...renames.map(([from]) => from)]);
  const existsAfter = new Set([...common, ...renames.map(([, to]) => to)]);
  for (const [from] of renames) {
    existsAfter.delete(from);
  }

  return differsOnlyInMovedImports(before, after, {
    beforePath: files.beforePath ?? "src/shared/x.ts",
    afterPath: files.afterPath ?? files.beforePath ?? "src/shared/x.ts",
    newPathByOldPath: new Map(renames),
    existsBefore: (path) => existsBefore.has(path),
    existsAfter: (path) => existsAfter.has(path),
  });
}

describe("differsOnlyInMovedImports", () => {
  it("is true for identical text", () => {
    expect(differs("export const a = 1;\n", "export const a = 1;\n")).toBe(true);
  });

  it("ignores whitespace, comments and trailing commas", () => {
    const before = 'import { a, b } from "./a"; // note\nrun(a, b);';
    const after = 'import {\n  a,\n  b,\n} from "./a";\nrun(a, b);';

    expect(differs(before, after)).toBe(true);
  });

  it.each([
    [
      "an importer moved down a level",
      'import { a } from "./a";\nuse(a);',
      'import { a } from "../a";\nuse(a);',
      { beforePath: "src/shared/x.ts", afterPath: "src/shared/deep/x.ts" },
    ],
    [
      "an importer and its target moved together",
      'import a from "./a";',
      'import a from "./a";',
      {
        beforePath: "src/shared/x.ts",
        afterPath: "src/logic/x.ts",
        renames: { "src/shared/a.ts": "src/logic/a.ts" },
      },
    ],
    [
      "a target moved and the import follows it",
      'import { a } from "./a";',
      'import { a } from "./deep/a";',
      { renames: { "src/shared/a.ts": "src/shared/deep/a.ts" } },
    ],
    [
      "a re-export follows a moved target",
      'export * from "./a";',
      'export * from "../b/a";',
      { renames: { "src/shared/a.ts": "src/b/a.ts" } },
    ],
    [
      "a mock follows a moved target",
      'vi.mock("./a", () => ({}));',
      'vi.mock("./deep/a", () => ({}));',
      { renames: { "src/shared/a.ts": "src/shared/deep/a.ts" } },
    ],
    [
      "a dynamic import follows a moved target",
      'const m = await import("./a");',
      'const m = await import("./deep/a");',
      { renames: { "src/shared/a.ts": "src/shared/deep/a.ts" } },
    ],
    [
      "a side-effect import follows a moved target",
      'import "./setup";',
      'import "./deep/setup";',
      { renames: { "src/shared/setup.ts": "src/shared/deep/setup.ts" } },
    ],
    [
      "a folder's index file moved",
      'import { a } from "./feature";',
      'import { a } from "./deep/feature";',
      { renames: { "src/shared/feature/index.ts": "src/shared/deep/feature/index.ts" } },
    ],
    ["an extension was added", 'import a from "./a";', 'import a from "./a.ts";', {}],
    ["a package import stays", 'import { z } from "zod";', 'import { z } from "zod";', {}],
  ])("is true when %s", (_name, before, after, files) => {
    expect(differs(before, after, files)).toBe(true);
  });

  it.each([
    [
      "one import target is swapped for another",
      'import { rate } from "./taxV1";',
      'import { rate } from "./taxV2";',
    ],
    ["a re-export target is swapped", 'export * from "./a";', 'export * from "./b";'],
    ["a mock target is swapped", 'vi.mock("./real");', 'vi.mock("./other");'],
    ["a package is swapped", 'import { z } from "zod";', 'import { z } from "valibot";'],
    ["a required package is swapped", 'const x = require("left");', 'const x = require("right");'],
    [
      "a dynamic import only starts with a literal",
      'await import("./a" + s);',
      'await import("./b" + s);',
    ],
    ["a template dynamic import changes", "import(`./l/${a}`);", "import(`./m/${a}`);"],
    [
      "a string mentions an import",
      `const m = "export rows from 'prod'";`,
      `const m = "export rows from 'test'";`,
    ],
    [
      "a template mentions an import",
      'const m = `import data from "a"`;',
      'const m = `import data from "b"`;',
    ],
    [
      "a call argument that is not a module changes",
      'new URL("x", import.meta.url);',
      'new URL("y", import.meta.url);',
    ],
    ["a binding is added", 'import { a } from "./a";', 'import { a, b } from "./a";'],
    ["a binding is renamed", 'import { a } from "./a";', 'import { b } from "./a";'],
    ["code changes", 'import { a } from "./a";\nrun(a);', 'import { a } from "./a";\nrun(a, 1);'],
    ["a string outside an import changes", 'const p = "./a";', 'const p = "../a";'],
    [
      "a type-only import becomes a value import",
      'import type { A } from "a";',
      'import { A } from "a";',
    ],
    ["an import is added", "run();", 'import { a } from "./a";\nrun();'],
    ["a keyword changes", "const a = 1;", "let a = 1;"],
    ["spacing inside a string changes", 'const s = "a  b";', 'const s = "a b";'],
  ])("is false when %s", (_name, before, after) => {
    expect(differs(before, after)).toBe(false);
  });

  it("is false when an import stays put but its target was moved away", () => {
    const files = { renames: { "src/shared/a.ts": "src/other/a.ts" } };

    expect(differs('import a from "./a";', 'import a from "./b";', files)).toBe(false);
  });

  it("tells a file from the folder index of the same name", () => {
    const existing = ["src/shared/feature.ts", "src/shared/feature/index.ts"];

    expect(
      differs('import a from "./feature/index";', 'import a from "./feature";', { existing }),
    ).toBe(false);
    expect(
      differs('import a from "./feature";', 'import a from "./feature/index";', { existing }),
    ).toBe(false);
  });

  it("does not take a folder index renamed onto another file for the file of the old name", () => {
    const files = {
      existing: ["src/shared/feature.ts"],
      renames: { "src/shared/feature/index.ts": "src/shared/moved.ts" },
    };

    expect(differs('import a from "./feature";', 'import a from "./moved";', files)).toBe(false);
  });

  it("is false when a module name resolves to no file", () => {
    expect(differs('import a from "./missing";', 'import a from "./missing";')).toBe(false);
  });

  it.each([
    [
      "a vitest environment",
      "// @vitest-environment jsdom\nrun();",
      "// @vitest-environment node\nrun();",
    ],
    ["a ts-expect-error", "// @ts-expect-error\nf(1);", "f(1);"],
    ["a ts-ignore", "f(1);", "// @ts-ignore\nf(1);"],
    ["an eslint-disable", "f(1);", "/* eslint-disable no-console */\nf(1);"],
    ["an oxlint-disable", "f(1);", "// oxlint-disable-next-line\nf(1);"],
    ["an istanbul ignore", "if (a) { f(1); }", "/* istanbul ignore next */ if (a) { f(1); }"],
    ["a Stryker disable", "const a = 1 + 2;", "// Stryker disable next-line all\nconst a = 1 + 2;"],
    ["a same-line eslint-disable", "foo();", "foo(); // eslint-disable-line no-console"],
    ["a same-line Stryker disable", "foo();", "foo(); // Stryker disable all"],
    [
      "a ts-expect-error inside a statement",
      "const a = f();",
      "const a = /* @ts-expect-error */ f();",
    ],
    [
      "a jsxImportSource pragma",
      "/** @jsxImportSource react */\nrun();",
      "/** @jsxImportSource preact */\nrun();",
    ],
    ["a jsx pragma", "run();", "/** @jsx h */\nrun();"],
  ])("counts %s as a change", (_name, before, after) => {
    expect(differs(before, after)).toBe(false);
  });

  it("ignores other comments, including a changed ordinary one", () => {
    expect(differs("// old note\nrun();", "/* new note */\nrun();")).toBe(true);
    expect(differs("run();", "run(); // trailing note")).toBe(true);
  });

  it("reads tsx when the file is tsx", () => {
    const files = { beforePath: "src/ui/A.tsx", afterPath: "src/ui/deep/A.tsx" };

    expect(
      differs(
        'import { B } from "./B";\nconst a = <B />;',
        'import { B } from "../B";\nconst a = <B />;',
        files,
      ),
    ).toBe(true);
  });
});
