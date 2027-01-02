import { describe, expect, it } from "vitest";

import type { ContentFilter } from "./contentFilter";
import { refusedWords } from "./refusedWords";
import { createWordListFilter } from "./wordListFilter";

const onlyWhole: ContentFilter = ({ text }) =>
  Promise.resolve(text === "one two three" ? "refused" : "allowed");
const never: ContentFilter = () => Promise.resolve("allowed");

describe("refusedWords", () => {
  const filter = createWordListFilter(["turnip", "sour beet"]);
  const find = (text: string) => refusedWords(filter, "passage", text);

  it.each([
    ["one word", "The old turnip sat there.", "turnip"],
    ["its punctuation", "Then: turnip! Everyone ran.", "turnip!"],
    ["a phrase of two words", "She ate a sour beet at noon.", "sour beet"],
    ["the first of two", "A turnip and another turnip.", "turnip"],
    ["accents", "One tûrnïp only.", "tûrnïp"],
    ["spaced letters", "He wrote t u r n i p on the wall.", "t u r n i p"],
    ["look-alike digits", "Behold the turn1p of doom", "turn1p"],
    ["a word alone", "turnip", "turnip"],
    ["a long text", `${"and so ".repeat(30)}turnip ${"went on ".repeat(30)}`, "turnip"],
  ])("finds %s, as typed", async (_what, text, found) => {
    expect(await find(text)).toBe(found);
  });

  // U+FDFA folds to 18 characters, so a short text can cost far more to search than its length says.
  it("does not search a text that folds to more than twice a passage", async () => {
    expect(await find(`${"a ".repeat(277)}turnip`)).toBe("turnip");
    expect(await find(`${"\uFDFA ".repeat(30)}turnip`)).toBeNull();
  });

  // Every part it names has been refused by itself, so a filter that misleads gets no words.
  it("gives nothing when the part it arrives at is allowed", async () => {
    expect(await refusedWords(never, "passage", "one two three")).toBeNull();
    expect(await refusedWords(onlyWhole, "passage", "one two three")).toBe("one two three");
    expect(await refusedWords(never, "passage", "")).toBeNull();
  });
});
