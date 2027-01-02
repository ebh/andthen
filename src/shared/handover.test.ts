import { describe, expect, it } from "vitest";

import {
  CODE_CHARACTERS,
  formatCode,
  newCode,
  newPass,
  normaliseCode,
  normaliseHandoverSecret,
} from "./handover";

/** Answers each call with the next of these bytes, repeated to the length asked for. */
function bytesOf(...calls: number[][]): (count: number) => Uint8Array {
  let next = 0;

  return (count) => {
    const bytes = calls[next] ?? [];
    next += 1;

    return Uint8Array.from({ length: count }, (_, index) => bytes[index % bytes.length] ?? 0);
  };
}

const PASS = "0f".repeat(32);

describe("a browser-to-app code", () => {
  it("has no characters that read as one another, and is shown in two groups", () => {
    expect(CODE_CHARACTERS).toHaveLength(31);
    expect(CODE_CHARACTERS).not.toMatch(/[01ILO]/);
    expect(formatCode("K7M4PX")).toBe("K7M 4PX");
  });

  it.each(["K7M4PX", "k7m 4px", " K7M-4PX ", "K7M–4PX", "K7M—4PX", "K7M\u00A04PX"])(
    "is understood as %j",
    (typed) => {
      expect(normaliseCode(typed)).toBe("K7M4PX");
      expect(normaliseHandoverSecret(typed)).toBe("K7M4PX");
    },
  );

  // A code with a 0 or an O is a misread one, and no code has them.
  it.each(["", "K7M4P", "K7M4PXX", "K7M4P0", "K7M4PO", "K7M.4PX", `${PASS}0`])(
    "can't be %j",
    (typed) => {
      expect(normaliseCode(typed)).toBeNull();
      expect(normaliseHandoverSecret(typed)).toBeNull();
    },
  );

  // 248 is the first byte past eight even rounds of 31. Used, it would make the first characters
  // likelier than the rest and the code easier to guess.
  it("gives each character the same chance, and asks for more bytes when too few are even", () => {
    expect(newCode(bytesOf([0, 30, 31, 247, 1, 2]))).toBe("2Z2Z34");
    expect(newCode(bytesOf([248, 255, 0, 1, 2, 3], [4, 5, 6, 7, 8, 9]))).toBe("234567");
  });
});

describe("a pass", () => {
  it("is 32 bytes in hex, and is taken only as it was made", () => {
    expect(newPass(bytesOf([15]))).toBe(PASS);
    expect(normaliseHandoverSecret(PASS)).toBe(PASS);
    expect(normaliseHandoverSecret(PASS.toUpperCase())).toBeNull();
    expect(normaliseHandoverSecret(` ${PASS}`)).toBeNull();
  });
});
