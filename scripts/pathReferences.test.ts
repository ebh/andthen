import { describe, expect, it } from "vitest";

import {
  findDeadReferences,
  frontmatterPaths,
  hookCommandPaths,
  isAllowed,
  markdownLinkTargets,
  markdownCodeWords,
  packageScriptWords,
  pathOfProseWord,
  pathOfWord,
  quotedStrings,
  rootNamesOf,
  strykerPaths,
  workflowPaths,
} from "./pathReferences.ts";

const files = ["src/ui/Story.tsx", "src/ui/Story.test.tsx", "scripts/dev.ts", "package.json"];
const rootNames = rootNamesOf(files);

describe("pathOfWord", () => {
  it.each([
    ["`src/ui/Story.tsx`", "src/ui/Story.tsx"],
    ["./src/ui", "src/ui"],
    ["src/ui/Story.tsx:12-20", "src/ui/Story.tsx"],
    ["src/ui/Story.tsx,", "src/ui/Story.tsx"],
    ["!src/**/*.test.ts", "src/**/*.test.ts"],
    ["src/ui/", "src/ui"],
    ["package.json", "package.json"],
    ["src/{app,client}/**", "src/{app,client}/**"],
    ["scripts/gone.ts", "scripts/gone.ts"],
    ["--config=scripts/gone.ts", "scripts/gone.ts"],
    ["NODE_OPTIONS=src/ui", "src/ui"],
  ])("reads %s as a path", (word, expected) => {
    expect(pathOfWord(word, rootNames)).toBe(expected);
  });

  it.each([
    "https://example.com/src/ui",
    "legal/<id>/v<n>.md",
    "$(git",
    "--output-dir",
    "react-native/index",
    "@types/node",
    "/etc/hosts",
    "~/code/src",
    "src/...",
    "--out=https://example.com/src",
    "--name=value",
    "",
  ])("skips %s", (word) => {
    expect(pathOfWord(word, rootNames)).toBeUndefined();
  });

  it("still recognises a folder that no longer exists, because the root list remembers it", () => {
    expect(pathOfWord("e2e/foo.ts", rootNames)).toBe("e2e/foo.ts");
  });
});

describe("pathOfProseWord", () => {
  it.each([
    ["test/", "test"],
    ["test/foo.ts", "test/foo.ts"],
    ["package.json", "package.json"],
    [".claude", ".claude"],
  ])("reads %s as a path", (word, expected) => {
    expect(pathOfProseWord(word, rootNames)).toBe(expected);
  });

  it.each(["test", "src", "test."])("skips the bare word %s", (word) => {
    expect(pathOfProseWord(word, rootNames)).toBeUndefined();
  });
});

function reference(value: string) {
  return { source: "doc.md", value };
}

describe("findDeadReferences", () => {
  it("passes files, folders and globs that match, and fails ones that do not", () => {
    const dead = findDeadReferences(
      [
        "src/ui/Story.tsx",
        "src/ui",
        "src/ui/**/*.{ts,tsx}",
        "src/*/Story.tsx",
        "src/ui/Gone.tsx",
        "src/gone/**",
        "scripts/*.tsx",
      ].map(reference),
      files,
    );

    expect(dead.map(({ value }) => value)).toEqual([
      "src/ui/Gone.tsx",
      "src/gone/**",
      "scripts/*.tsx",
    ]);
  });

  it("does not treat a longer name as a folder prefix", () => {
    expect(findDeadReferences([reference("src/u")], files)).toHaveLength(1);
  });

  it("passes an allowed path that is not tracked", () => {
    expect(findDeadReferences([reference("dist/index.html")], files)).toEqual([]);
  });
});

describe("isAllowed", () => {
  it.each([
    ["dist", true],
    ["dist/sw.js", true],
    ["distant/x", false],
    ["public/icon-192.png", true],
    ["public/other.png", false],
    ["src/entry", true],
    ["src/entry.ts", false],
  ])("%s: %s", (path, expected) => {
    expect(isAllowed(path)).toBe(expected);
  });
});

describe("markdownCodeWords", () => {
  it("returns the words of inline code and fenced blocks, not prose", () => {
    const markdown = [
      "Edit src/prose.ts and `src/ui/a.ts` then `node scripts/b.ts`.",
      "```sh",
      "node scripts/fenced.ts",
      "```",
      "See `docs/x.md` too.",
    ].join("\n");

    expect(markdownCodeWords(markdown)).toEqual([
      "src/ui/a.ts",
      "node",
      "scripts/b.ts",
      "node",
      "scripts/fenced.ts",
      "docs/x.md",
    ]);
  });
});

describe("markdownLinkTargets", () => {
  it("resolves link targets from the folder of the file that holds them", () => {
    const markdown = [
      "See [design](design.md), [rule](../.claude/rules/ui.md#top) and [src](/src/a.ts).",
      'Also [api](api.md "The API") and ![shot](img/a.png).',
    ].join("\n");

    expect(markdownLinkTargets(markdown, "docs/index.md")).toEqual([
      "docs/design.md",
      ".claude/rules/ui.md",
      "src/a.ts",
      "docs/api.md",
      "docs/img/a.png",
    ]);
  });

  it("leaves out web links, anchors, mail links and links that leave the repo", () => {
    const markdown =
      "[a](https://x.dev/a) [b](#top) [c](mailto:x@y.z) [d](../../outside.md) [e](<>) [f]()";

    expect(markdownLinkTargets(markdown, "docs/index.md")).toEqual([]);
  });

  it("leaves out links in fenced code and inline code", () => {
    const markdown = "```md\n[a](gone.md)\n```\n`[b](gone.md)`";

    expect(markdownLinkTargets(markdown, "docs/index.md")).toEqual([]);
  });
});

describe("frontmatterPaths", () => {
  it("reads the paths list and stops at the next key", () => {
    const rule =
      '---\npaths:\n  - "src/app/**"\n  - src/ui/**\nother: x\n  - nope\n---\n\n# Title\n';

    expect(frontmatterPaths(rule)).toEqual(["src/app/**", "src/ui/**"]);
  });

  it("returns nothing without front matter", () => {
    expect(frontmatterPaths("# Title\n- paths:")).toEqual([]);
  });
});

describe("workflowPaths", () => {
  it("reads paths filters and node commands", () => {
    const workflow = [
      "on:",
      "  push:",
      "    paths:",
      "      - scripts/icons.ts",
      "      - 'src/**'",
      "    branches: [main]",
      "jobs:",
      "  a:",
      "    steps:",
      "      - run: node scripts/ensureGeneratedCss.ts",
    ].join("\n");

    expect(workflowPaths(workflow)).toEqual([
      "scripts/icons.ts",
      "src/**",
      "scripts/ensureGeneratedCss.ts",
    ]);
  });
});

describe("hookCommandPaths", () => {
  it("reads the script a hook runs", () => {
    const settings = JSON.stringify({
      hooks: {
        PreToolUse: [
          {
            hooks: [{ command: 'node "$(git rev-parse --show-toplevel)/scripts/guard.ts"' }],
          },
        ],
      },
    });

    expect(hookCommandPaths(settings)).toEqual(["scripts/guard.ts"]);
  });
});

describe("packageScriptWords and strykerPaths", () => {
  it("lists script words", () => {
    const json = JSON.stringify({ scripts: { dev: "node scripts/dev.ts --x" } });

    expect(packageScriptWords(json)).toEqual(["node", "scripts/dev.ts", "--x"]);
  });

  it("lists the Vitest config Stryker runs", () => {
    const json = JSON.stringify({ vitest: { configFile: "vitest.config.ts" } });

    expect(strykerPaths(json)).toEqual(["vitest.config.ts"]);
  });

  it("lists local plugins and mutate entries, not package plugins", () => {
    const json = JSON.stringify({
      plugins: ["@stryker-mutator/vitest-runner", "./scripts/p.ts"],
      mutate: ["src/**", "!src/x.ts"],
    });

    expect(strykerPaths(json)).toEqual(["./scripts/p.ts", "src/**", "!src/x.ts"]);
  });
});

describe("quotedStrings", () => {
  it("returns both quote styles and skips whole-line comments", () => {
    const text = ['// "ignored/comment"', 'a: "src/one", b: \'src/two\' // "src/three"'].join("\n");

    expect(quotedStrings(text)).toEqual(["src/one", "src/two", "src/three"]);
  });
});
