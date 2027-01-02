import { z } from "zod";

/**
 * How a browser hands its user to the app. Only `app_started` proves that the two belong to one
 * person: the app's own secret has to come back with the pass.
 */
export const handoverTypeSchema = z.enum(["app_started", "page_started", "typed"]);
export type HandoverType = z.infer<typeof handoverTypeSchema>;

/** 32 random bytes in hex: a pass, or the secret the app keeps while it waits for one. */
export const handoverPassSchema = z.string().regex(/^[0-9a-f]{64}$/);

/** The characters of a browser-to-app code: no 0, 1, I, L or O, which read as one another. */
export const CODE_CHARACTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const CODE_LENGTH = 6;

const CODE = new RegExp(`^[${CODE_CHARACTERS}]{${CODE_LENGTH.toString()}}$`);

/** How long each kind works for, from when the browser asks for it. */
export const HANDOVER_LIFETIME_MS: Record<HandoverType, number> = {
  app_started: 5 * 60 * 1000,
  page_started: 5 * 60 * 1000,
  typed: 10 * 60 * 1000,
};

/** A code as typed, without spaces and dashes and in capitals, or null when it can't be one. */
export function normaliseCode(typed: string): string | null {
  const code = typed.replaceAll(/[\s\-–—]/gu, "").toUpperCase();

  return CODE.test(code) ? code : null;
}

/** A code as shown: two groups of three. */
export function formatCode(code: string): string {
  const half = CODE_LENGTH / 2;

  return `${code.slice(0, half)} ${code.slice(half)}`;
}

/** The pass or the code a request carries, as it is hashed, or null when it is neither. */
export function normaliseHandoverSecret(secret: string): string | null {
  return handoverPassSchema.safeParse(secret).success ? secret : normaliseCode(secret);
}

/** The bytes below this many give each character the same chance. */
const EVEN_BYTES = 256 - (256 % CODE_CHARACTERS.length);

/** A random code. `randomBytes` is asked again until enough of its bytes are usable. */
export function newCode(randomBytes: (count: number) => Uint8Array): string {
  const pick = (code: string): string => {
    if (code.length >= CODE_LENGTH) {
      return code.slice(0, CODE_LENGTH);
    }
    const more = Array.from(randomBytes(CODE_LENGTH))
      .filter((byte) => byte < EVEN_BYTES)
      .map((byte) => CODE_CHARACTERS.charAt(byte % CODE_CHARACTERS.length));

    return pick(code + more.join(""));
  };

  return pick("");
}

/** 32 random bytes in hex. */
export function newPass(randomBytes: (count: number) => Uint8Array): string {
  return Array.from(randomBytes(32), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
