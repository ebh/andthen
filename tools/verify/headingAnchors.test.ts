import { describe, expect, it } from "vitest";

import { anchorReferences, findDeadAnchors, headingAnchors } from "./headingAnchors.ts";

describe("headingAnchors", () => {
  it.each([
    ["## Smoke tests", "smoke-tests"],
    ["### The name, in `app.json`", "the-name-in-appjson"],
    ["## Do and don't", "do-and-dont"],
    ["## @expo/ui", "expoui"],
    ["## [Voice](brand.md) and tone", "voice-and-tone"],
  ])("slugs %s as GitHub does", (heading, anchor) => {
    expect([...headingAnchors(heading)]).toEqual([anchor]);
  });

  it("numbers a repeated heading", () => {
    expect([...headingAnchors("## Updates\n\n## Updates")]).toEqual(["updates", "updates-1"]);
  });

  it("ignores a comment line inside a code block", () => {
    expect([...headingAnchors("```sh\n# Not a heading\n```\n\n## Real")]).toEqual(["real"]);
  });
});

describe("anchorReferences", () => {
  it("resolves a link against the file that holds it", () => {
    expect(anchorReferences("[tone](../../docs/brand.md#tone)", ".claude/rules/ui.md")).toEqual([
      { source: ".claude/rules/ui.md", target: "docs/brand.md", anchor: "tone" },
    ]);
  });

  it("reads a link with no path as one to its own file", () => {
    expect(anchorReferences("[above](#tone)", "docs/brand.md")).toEqual([
      { source: "docs/brand.md", target: "docs/brand.md", anchor: "tone" },
    ]);
  });

  it("reads a link that starts with a slash from the repository root", () => {
    expect(anchorReferences("[tone](/docs/brand.md#tone)", "docs/a.md")).toEqual([
      { source: "docs/a.md", target: "docs/brand.md", anchor: "tone" },
    ]);
  });

  it("reads a path in backticks from the repository root", () => {
    expect(anchorReferences("See `docs/brand.md#tone`.", ".claude/skills/x/SKILL.md")).toEqual([
      { source: ".claude/skills/x/SKILL.md", target: "docs/brand.md", anchor: "tone" },
    ]);
  });

  it.each([
    ["a web address", "[docs](https://example.com/page#part)"],
    ["a link with no anchor", "[brand](brand.md)"],
    ["a link inside a code block", "```md\n[tone](brand.md#tone)\n```"],
  ])("skips %s", (_name, markdown) => {
    expect(anchorReferences(markdown, "docs/a.md")).toEqual([]);
  });
});

describe("findDeadAnchors", () => {
  const anchors = new Map([["docs/brand.md", new Set(["tone"])]]);

  it("returns a reference to a heading the target lacks", () => {
    const live = { source: "docs/a.md", target: "docs/brand.md", anchor: "tone" };
    const dead = { source: "docs/a.md", target: "docs/brand.md", anchor: "voice" };

    expect(findDeadAnchors([live, dead], anchors)).toEqual([dead]);
  });

  it("returns a reference to a file it does not know", () => {
    const missing = { source: "docs/a.md", target: "docs/gone.md", anchor: "tone" };

    expect(findDeadAnchors([missing], anchors)).toEqual([missing]);
  });
});
