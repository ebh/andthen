// A block comment runs to its end, over as many lines as it takes, and a line comment to the end of
// its line. Lint reads a comment as a switch only when it starts with one.
const DISABLE_COMMENT =
  /\/\*\s*(?:oxlint|eslint)-disable(?:-next-line|-line)?\b([\s\S]*?)\*\/|\/\/\s*(?:oxlint|eslint)-disable(?:-next-line|-line)?\b(.*)/g;

/**
 * Whether a lint comment in `source` turns off the rule that bans effects: by naming it, or by
 * naming no rule, which turns off every one.
 */
export function switchesOffEffectBan(source: string): boolean {
  return [...source.matchAll(DISABLE_COMMENT)].some(([, block, line]) => {
    const rules = (block ?? line ?? "").replace(/--[\s\S]*|,/g, "").trim();

    return rules === "" || rules.includes("no-restricted-imports");
  });
}
