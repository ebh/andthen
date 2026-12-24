import { describe, expect, it } from "vitest";

import { textToCaretWordEnd } from "./caretWord";

describe("textToCaretWordEnd", () => {
  it.each([
    { title: "goes on to the end of the word", at: "well, abc|all of it", to: "well, abcall" },
    {
      title: "takes the punctuation that sticks to it",
      at: "it was al|l, then",
      to: "it was all,",
    },
    { title: "stops at a caret after a word", at: "it was| all", to: "it was" },
    {
      title: "stops at a caret before a word, which can still move alone",
      at: "it |was",
      to: "it ",
    },
    {
      title: "stops after a hyphen, where a line can break",
      at: "a we|ll-worn path",
      to: "a well-",
    },
    { title: "stops at a new line", at: "one tw|o\nthree", to: "one two" },
    {
      title: "stops at once in text that breaks anywhere",
      at: "昔々ある|ところに",
      to: "昔々ある",
    },
    { title: "goes to the end of the draft", at: "the en|d", to: "the end" },
    { title: "has nothing to add at the end", at: "the end|", to: "the end" },
    {
      title: "goes on through a word of 30 letters",
      at: `${"a".repeat(10)}|${"b".repeat(20)}`,
      to: `${"a".repeat(10)}${"b".repeat(20)}`,
    },
    {
      title: "stops in a longer one, which a line breaks anyway",
      at: `${"a".repeat(10)}|${"b".repeat(21)}`,
      to: "a".repeat(10),
    },
    { title: "stops at once in Thai", at: "กาล|ครั้งหนึ่ง", to: "กาล" },
    { title: "stops at once in Lao", at: "ກາ|ລະຄັ້ງ", to: "ກາ" },
    { title: "stops at once in Khmer", at: "កា|លមួយ", to: "កា" },
    { title: "stops at once in Burmese", at: "တစ|ခါ", to: "တစ" },
    { title: "stops between emoji", at: "😀😀|😀😀", to: "😀😀" },
    { title: "stops between flags", at: "🇦🇺|🇳🇿", to: "🇦🇺" },
    { title: "stops where a word meets an emoji", at: "hoo|ray😀", to: "hooray" },
    { title: "stops between an emoji and a word", at: "👍🏽|yes", to: "👍🏽" },
    { title: "keeps a skin tone with its emoji", at: "👍|🏽😀", to: "👍🏽" },
    { title: "keeps joined emoji whole", at: "👩|\u200D💻😀", to: "👩\u200D💻" },
    { title: "keeps a Thai vowel sign with its letter", at: "ท|ี่นี่", to: "ที่" },
    { title: "keeps an accent with its letter", at: "cafe|\u0301s, then", to: "cafe\u0301s," },
    {
      title: "goes on through a word that follows an emoji",
      at: `😀${"a".repeat(29)}|b`,
      to: `😀${"a".repeat(29)}b`,
    },
    {
      title: "goes on through a word of 30 letters right after an emoji",
      at: `😀${"a".repeat(30)}|, b`,
      to: `😀${"a".repeat(30)}`,
    },
  ])("$title", ({ at, to }) => {
    const caret = at.indexOf("|");

    expect(textToCaretWordEnd(at.replace("|", ""), caret)).toBe(to);
  });

  // Pins that a long run with no spaces does not slow each redraw. Looking for the start of a word
  // from the start of the draft took over two seconds here, as it failed once for each letter.
  it("is quick after a very long run with no spaces", () => {
    const draft = `${"a".repeat(60_000)} `;
    const from = performance.now();

    expect(textToCaretWordEnd(draft, draft.length)).toBe(draft);
    expect(performance.now() - from).toBeLessThan(1000);
  });
});
