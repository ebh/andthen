import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { anchorReferences, findDeadAnchors, headingAnchors } from "./headingAnchors.ts";
import { clearGitEnvironment } from "./testGitRepo.ts";

const topLevel = join(dirname(fileURLToPath(import.meta.url)), "../..");

clearGitEnvironment();

const markdownByFile = new Map(
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    cwd: topLevel,
    encoding: "utf8",
  })
    .split("\0")
    .filter((file) => /^(docs\/.*|\.claude\/(rules|skills)\/.*|README|CLAUDE)\.md$/.test(file))
    .filter((file) => existsSync(join(topLevel, file)))
    .map((file) => [file, readFileSync(join(topLevel, file), "utf8")]),
);

describe("links to a heading in the docs, rules and skills", () => {
  it("all match a heading", () => {
    const references = [...markdownByFile].flatMap(([file, text]) => anchorReferences(text, file));
    const anchors = new Map(
      [...markdownByFile].map(([file, text]) => [file, headingAnchors(text)]),
    );

    expect(references.length).toBeGreaterThan(0);
    const dead = findDeadAnchors(references, anchors).map(
      ({ source, target, anchor }) => `${source}: ${target}#${anchor}`,
    );

    expect(dead).toEqual([]);
  });
});
