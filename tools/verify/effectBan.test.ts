import { describe, expect, it } from "vitest";

import { switchesOffEffectBan } from "./effectBan.ts";

describe("switchesOffEffectBan", () => {
  it.each([
    ["the rule on the next line", "// oxlint-disable-next-line no-restricted-imports"],
    ["the rule on its own line", 'import x from "x"; // oxlint-disable-line no-restricted-imports'],
    ["the rule in a list", "// oxlint-disable no-var, no-restricted-imports -- needed"],
    ["the rule in a block comment", "/* eslint-disable no-restricted-imports */"],
    ["the rule under its plugin", "// oxlint-disable eslint/no-restricted-imports"],
    ["every rule", "// oxlint-disable-next-line"],
    ["every rule, by a list with nothing in it", "// oxlint-disable-next-line ,"],
    ["every rule, with a reason", "/* oxlint-disable -- generated */"],
    ["the rule after another comment", "// oxlint-disable no-var\n// oxlint-disable"],
    [
      "the rule on a later line of a comment",
      "/* oxlint-disable no-var,\n   no-restricted-imports */",
    ],
    [
      "the rule in the second comment of a line",
      "/* eslint-disable no-var */ /* eslint-disable */",
    ],
    [
      "the rule after a glob that looks like a comment",
      'const g = "src/**";\n/* oxlint-disable */',
    ],
  ])("finds a comment that turns off %s", (_name, source) => {
    expect(switchesOffEffectBan(source)).toBe(true);
  });

  it.each([
    ["no comment", 'import { useState } from "react";'],
    ["another rule", "// oxlint-disable-next-line typescript/unbound-method"],
    ["the ban named only in the reason", "// oxlint-disable no-var -- not no-restricted-imports"],
    ["another rule in a block comment", "/* eslint-disable no-var */"],
    ["another rule on a later line of a comment", "/* oxlint-disable\n   no-var */"],
    [
      "the ban named on a later line of the reason",
      "/* oxlint-disable no-var --\n no-restricted-imports */",
    ],
    ["a comment that only mentions a switch", "// Never write oxlint-disable here."],
  ])("passes a source with %s", (_name, source) => {
    expect(switchesOffEffectBan(source)).toBe(false);
  });
});
