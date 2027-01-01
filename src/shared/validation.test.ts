import { describe, expect, it } from "vitest";

import {
  chooseDisplayName,
  displayNameKey,
  numberedDisplayName,
  joinRefusalBeforeWrite,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_PARTICIPANTS,
  MAX_PASSAGE_LENGTH,
  displayNameLength,
  normaliseStoryId,
  passageLength,
  TURN_WINDOW_MS,
  truncatePassage,
  validateDisplayName,
  validatePassage,
} from "./validation";

const FAMILY = "👨‍👩‍👧‍👦"; // four people joined by ZWJ: 7 code points, 1 grapheme
const E_ACUTE_DECOMPOSED = "é"; // "e" plus a combining acute accent: 2 code points

describe("limits", () => {
  it("pins the agreed values", () => {
    expect(MAX_PASSAGE_LENGTH).toBe(280);
    expect(MAX_DISPLAY_NAME_LENGTH).toBe(40);
    expect(MAX_PARTICIPANTS).toBe(50);
    expect(TURN_WINDOW_MS).toBe(86_400_000);
  });
});

describe("validatePassage", () => {
  it("accepts exactly the limit", () => {
    const text = "a".repeat(MAX_PASSAGE_LENGTH);
    expect(validatePassage(text)).toEqual({ ok: true, value: text });
  });

  it("rejects one over the limit", () => {
    expect(validatePassage("a".repeat(MAX_PASSAGE_LENGTH + 1))).toEqual({
      ok: false,
      reason: "too_long",
    });
  });

  it("returns the trimmed text", () => {
    expect(validatePassage("  Once upon a time.\n")).toEqual({
      ok: true,
      value: "Once upon a time.",
    });
  });

  // Each pins one side of trim(): only trimming both ends brings these to the limit.
  it.each([
    ["leading", ` ${"a".repeat(MAX_PASSAGE_LENGTH)}`],
    ["trailing", `${"a".repeat(MAX_PASSAGE_LENGTH)} `],
  ])("does not count %s whitespace", (_side, text) => {
    expect(validatePassage(text)).toEqual({ ok: true, value: "a".repeat(MAX_PASSAGE_LENGTH) });
  });

  it.each(["", "   ", "\n\t "])("rejects empty or blank %j", (text) => {
    expect(validatePassage(text)).toEqual({ ok: false, reason: "empty" });
  });

  it("accepts a single grapheme", () => {
    expect(validatePassage("a")).toEqual({ ok: true, value: "a" });
  });

  it.each([
    ["an emoji", "😀"],
    ["a ZWJ family emoji", FAMILY],
    ["a letter with a combining mark", E_ACUTE_DECOMPOSED],
    ["a flag", "🇳🇿"],
  ])("counts %s as one grapheme", (_name, grapheme) => {
    const atLimit = grapheme.repeat(MAX_PASSAGE_LENGTH);
    expect(validatePassage(atLimit)).toEqual({ ok: true, value: atLimit });
    expect(validatePassage(grapheme.repeat(MAX_PASSAGE_LENGTH + 1))).toEqual({
      ok: false,
      reason: "too_long",
    });
  });
});

describe("passageLength", () => {
  it("counts trimmed graphemes, so an emoji is 1", () => {
    expect(passageLength("")).toBe(0);
    expect(passageLength("  ab  ")).toBe(2);
    expect(passageLength(`a${FAMILY}b`)).toBe(3);
  });
});

describe("displayNameLength", () => {
  it("counts trimmed graphemes, as the check on a name does", () => {
    expect(displayNameLength(` a${FAMILY} `)).toBe(2);
  });
});

describe("truncatePassage", () => {
  it("trims and leaves a passage within the limit alone", () => {
    expect(truncatePassage("  Short one.  ")).toBe("Short one.");
    expect(truncatePassage(` ${"a".repeat(MAX_PASSAGE_LENGTH)}`)).toBe(
      "a".repeat(MAX_PASSAGE_LENGTH),
    );
    expect(truncatePassage("a".repeat(MAX_PASSAGE_LENGTH))).toBe("a".repeat(MAX_PASSAGE_LENGTH));
  });

  it("cuts to the limit in graphemes, never inside one", () => {
    const cut = truncatePassage(`${"a".repeat(MAX_PASSAGE_LENGTH - 1)}${FAMILY}${FAMILY}`);

    expect(cut).toBe(`${"a".repeat(MAX_PASSAGE_LENGTH - 1)}${FAMILY}`);
  });

  it("trims whitespace the cut leaves at the end", () => {
    expect(truncatePassage(`${"a".repeat(MAX_PASSAGE_LENGTH - 1)} b`)).toBe(
      "a".repeat(MAX_PASSAGE_LENGTH - 1),
    );
  });

  it("returns an empty string for blank text", () => {
    expect(truncatePassage(" \n ")).toBe("");
  });
});

describe("validateDisplayName", () => {
  it("accepts exactly the limit", () => {
    const name = "a".repeat(MAX_DISPLAY_NAME_LENGTH);
    expect(validateDisplayName(name)).toEqual({ ok: true, value: name });
  });

  it("rejects one over the limit", () => {
    expect(validateDisplayName("a".repeat(MAX_DISPLAY_NAME_LENGTH + 1))).toEqual({
      ok: false,
      reason: "too_long",
    });
  });

  it("counts graphemes, not code points", () => {
    const name = FAMILY.repeat(MAX_DISPLAY_NAME_LENGTH);
    expect(validateDisplayName(name)).toEqual({ ok: true, value: name });
  });

  it("trims, and rejects a blank name", () => {
    expect(validateDisplayName("  Ana ")).toEqual({ ok: true, value: "Ana" });
    expect(validateDisplayName("  ")).toEqual({ ok: false, reason: "empty" });
  });
});

describe("displayNameKey", () => {
  it("ignores case", () => {
    expect(displayNameKey("Ana")).toBe("ana");
    expect(displayNameKey("ANA")).toBe(displayNameKey("ana"));
  });

  // Pins the uppercase step: "ß".toLowerCase() alone stays "ß", which would let "Strauß"
  // and "STRAUSS" both join one story.
  it("folds ß and SS together", () => {
    expect(displayNameKey("Strauß")).toBe(displayNameKey("STRAUSS"));
  });

  // Pins NFKC: without it the two spellings of "é" are different keys.
  it("treats composed and decomposed accents as one name", () => {
    expect(displayNameKey("René")).toBe(displayNameKey(`Ren${E_ACUTE_DECOMPOSED}`));
  });

  it("ignores surrounding whitespace", () => {
    expect(displayNameKey(" Ana ")).toBe("ana");
  });
});

describe("chooseDisplayName", () => {
  it.each([
    ["the trimmed name asked for", "  Ana  ", null, "Ana"],
    ["the name asked for over the default name", "Anna", "Ana", "Anna"],
    ["the default name when none is asked for", undefined, "Ana", "Ana"],
  ])("takes %s, with its key", (_case, requested, defaultName, displayName) => {
    expect(chooseDisplayName(requested, defaultName)).toEqual({
      displayName,
      displayNameKey: displayNameKey(displayName),
    });
  });

  it.each([
    ["no name from a user with no default name", undefined, null],
    ["a blank name, whatever the default name", "   ", "Ana"],
    ["a name over the limit", "x".repeat(MAX_DISPLAY_NAME_LENGTH + 1), "Ana"],
  ])("refuses %s", (_case, requested, defaultName) => {
    expect(chooseDisplayName(requested, defaultName)).toBeNull();
  });
});

function taking(...taken: string[]): (key: string) => boolean {
  return (key) => !taken.includes(key);
}

describe("numberedDisplayName", () => {
  it.each([
    ["the number 2 first", "Ben", taking("ben"), "Ben 2"],
    ["the next number free", "Ben", taking("ben", "ben 2", "ben 3"), "Ben 4"],
    [
      "a name cut to fit",
      "x".repeat(MAX_DISPLAY_NAME_LENGTH),
      taking(),
      `${"x".repeat(MAX_DISPLAY_NAME_LENGTH - 2)} 2`,
    ],
    [
      "a name cut between characters, with no space left over",
      `${"👩‍👩‍👧".repeat(MAX_DISPLAY_NAME_LENGTH - 3)} xx`,
      taking(),
      `${"👩‍👩‍👧".repeat(MAX_DISPLAY_NAME_LENGTH - 3)} 2`,
    ],
  ])("gives %s", (_case, name, isFree, displayName) => {
    expect(numberedDisplayName(name, isFree)).toEqual({
      displayName,
      displayNameKey: displayNameKey(displayName),
    });
  });
});

describe("normaliseStoryId", () => {
  it("keeps a lowercase ID as is", () => {
    expect(normaliseStoryId("abc12")).toBe("abc12");
  });

  it("lowercases uppercase ASCII", () => {
    expect(normaliseStoryId("ABC12")).toBe("abc12");
    expect(normaliseStoryId("AbC12")).toBe("abc12");
  });

  // U+212A KELVIN SIGN lowercases to ASCII "k"; accepting it would alias "Kabc1" to "kabc1".
  it("rejects a non-ASCII letter that lowercases to ASCII", () => {
    expect(normaliseStoryId("Kabc1")).toBeNull();
  });

  it.each(["abc1", "abc123", "abc-1", "", " abc12", "abc12 "])("rejects %j", (raw) => {
    expect(normaliseStoryId(raw)).toBeNull();
  });
});

describe("joinRefusalBeforeWrite", () => {
  const FREE = { alreadyJoined: false, nameTaken: false, activeWriterCount: 0 };
  const ROOM_LEFT = MAX_PARTICIPANTS - 1;

  it.each([
    ["nothing wrong", FREE, null],
    ["one place left", { ...FREE, activeWriterCount: ROOM_LEFT }, null],
    ["already joined", { ...FREE, alreadyJoined: true }, "already_joined"],
    ["name taken", { ...FREE, nameTaken: true }, "name_taken"],
    ["story full", { ...FREE, activeWriterCount: MAX_PARTICIPANTS }, "story_full"],
    ["over the cap", { ...FREE, activeWriterCount: MAX_PARTICIPANTS + 1 }, "story_full"],
    [
      "already joined and name taken",
      { ...FREE, alreadyJoined: true, nameTaken: true },
      "already_joined",
    ],
    [
      "already joined and story full",
      { ...FREE, alreadyJoined: true, activeWriterCount: MAX_PARTICIPANTS },
      "already_joined",
    ],
    [
      "name taken and story full",
      { ...FREE, nameTaken: true, activeWriterCount: MAX_PARTICIPANTS },
      "name_taken",
    ],
    [
      "all three",
      { alreadyJoined: true, nameTaken: true, activeWriterCount: MAX_PARTICIPANTS },
      "already_joined",
    ],
  ])("with %s answers %s", (_case, facts, expected) => {
    expect(joinRefusalBeforeWrite(facts)).toBe(expected);
  });
});
