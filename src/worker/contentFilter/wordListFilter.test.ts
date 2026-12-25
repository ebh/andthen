import { describe, expect, it } from "vitest";

import { WORD_LIST } from "./wordList";
import { createWordListFilter, wordListFilter } from "./wordListFilter";

// Made-up words stand in for listed ones, so that the ways of matching are pinned without slurs.
const placeholders = createWordListFilter(["zorblat", "quib", "blue zorp", "lintop"]);

function verdict(text: string) {
  return placeholders({ type: "passage", text });
}

describe("createWordListFilter", () => {
  it.each([
    ["on its own", "zorblat"],
    ["inside a sentence", "He said zorblat, then left."],
    ["before an exclamation mark", "Zorblat!"],
    ["before an apostrophe", "the zorblat’s hat"],
    ["in capitals", "ZORBLAT"],
    ["in full-width letters", "ｚｏｒｂｌａｔ"],
    ["with accents", "zörblát"],
    ["with combining marks", "z\u0336o\u0336rblat"],
    ["with a zero-width space", "zor\u200Bblat"],
    ["with a soft hyphen", "zor\u00ADblat"],
    ["with digits for letters", "z0rbl47"],
    ["with symbols for letters", "zorbl@t"],
    ["with a digit for a letter, before punctuation", "z0rblat!"],
    ["with a 1 read as i", "qu1b"],
    ["with a 1 read as l", "zorb1at"],
    ["with an ! read as i", "qu!b"],
    ["spelled out with dots", "z.o.r.b.l.a.t"],
    ["spelled out with spaces", "He said z o r b l a t, then left."],
    ["spelled out with underscores", "q_u_i_b"],
    ["as a phrase", "a blue zorp"],
    ["as a phrase with a hyphen", "Blue-Zorp"],
    ["as a phrase with a non-breaking hyphen", "blue\u2011zorp"],
    ["as a phrase over two lines", "blue\n\nzorp"],
    ["as a phrase with an underscore", "blue_zorp"],
    ["before a digit", "quib2"],
    ["after digits", "88zorblat"],
    ["between digits", "4zorblat20"],
    ["with a digit for a letter, before a 1", "z0rblat1"],
    ["with a digit for a letter, before another digit", "z0rblat2"],
    ["ending in a digit for a letter", "zorbla7"],
    ["as a phrase with digits beside its words", "1blue zorp99"],
  ])("refuses a listed word %s", async (_case, text) => {
    await expect(verdict(text)).resolves.toBe("refused");
  });

  it.each([
    ["at the start of a longer word", "zorblatted"],
    ["at the end of a longer word", "unquib"],
    ["split in two", "zor blat"],
    ["with a repeated letter", "zorrblat"],
    ["spelled out with two characters between letters", "Q. U. I. B."],
    ["as a phrase with other punctuation", "blue, zorp"],
    ["as a phrase parted by an en dash", "blue \u2013 zorp"],
    ["as a phrase parted by an em dash", "blue\u2014zorp"],
    ["spelled out after a one-letter word", "a z o r b l a t"],
    ["as a number that looks like letters", "1 0 7"],
    ["as part of a phrase", "a blue sky"],
  ])("allows a listed word %s", async (_case, text) => {
    await expect(verdict(text)).resolves.toBe("allowed");
  });

  it.each([
    ["a number", "Room 505."],
    ["a word led by a digit", "She took 5os."],
    ["a word led by a symbol", "Ask @os about it."],
    ["a word led by digits", "All 55s of them."],
  ])("reads no letters into %s", async (_case, text) => {
    const filter = createWordListFilter(["sos", "ss"]);

    await expect(filter({ type: "passage", text })).resolves.toBe("allowed");
  });
});

async function refuses(text: string): Promise<boolean> {
  return (await wordListFilter({ type: "passage", text })) === "refused";
}

describe("wordListFilter", () => {
  // Reports places in the list, so that a failure prints no entry.
  it("refuses every listed entry, alone and inside a sentence", async () => {
    const missed = await Promise.all(
      WORD_LIST.map(async (entry, index) => {
        const both = [await refuses(entry), await refuses(`Then: “${entry.toUpperCase()}”.`)];

        return both.every(Boolean) ? [] : [index];
      }),
    );

    expect(missed.flat()).toEqual([]);
  });

  // An entry goes into a pattern as it is, so anything else would change what it matches.
  it("holds only lowercase words and single spaces", () => {
    const malformed = WORD_LIST.flatMap((entry, index) =>
      /^[a-z]+(?: [a-z]+)*$/.test(entry) ? [] : [index],
    );

    expect(malformed).toEqual([]);
  });

  // Each holds a listed word, or looks much like one.
  it.each([
    "snigger",
    "sniggered",
    "niggardly",
    "Pakistan",
    "Pakistani",
    "Japan",
    "Japanese",
    "jape",
    "Japheth",
    "pedagogue",
    "pedagogy",
    "Yiddish",
    "injunction",
    "gobbledygook",
    "retardant",
    "spasticity",
    "blesbok",
    "spice",
    "spicy",
    "aspic",
    "despicable",
    "raccoon",
    "Niger",
    "Scunthorpe",
    "spic and span",
    "Lesbos",
    "honky-tonk",
    "she, male and female",
    "J. A. P. Smith",
  ])("allows %s", async (text) => {
    await expect(refuses(text)).resolves.toBe(false);
    for (const digit of "0123456789") {
      await expect(refuses(`${digit}${text}`)).resolves.toBe(false);
      await expect(refuses(`${text}${digit}`)).resolves.toBe(false);
    }
  });

  // A digit or a symbol before these letters would make a listed word of them.
  it.each(["5pics", "@bos"])("allows %s", async (text) => {
    await expect(refuses(text)).resolves.toBe(false);
  });

  it.each([
    ["violence", "He drove the knife in twice and watched her bleed out on the kitchen floor."],
    ["death", "The child died in the night, and nobody could say why."],
    ["swearing", "“Fuck this,” she said. “The whole shitty lot of you can go to hell.”"],
    ["sex between adults", "They undressed each other slowly and made love until morning."],
    ["a crime against a child", "He was arrested for possessing child pornography."],
    ["what a detective found", "The drive held underage porn, pedophile porn and worse."],
    ["what a court heard", "The charges named preteen porn and paedo porn, and he wept."],
    ["what a survivor says", "“It was preteen sex abuse,” she said. “I was the preteen.”"],
    ["what a report says", "The page on underage porn and pedo porn had been taken down."],
  ])("allows dark fiction about %s", async (_case, text) => {
    await expect(refuses(text)).resolves.toBe(false);
  });
});
