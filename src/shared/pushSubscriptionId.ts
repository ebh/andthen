/** Hashes bytes with SHA-256. The browser and the Worker use Web Crypto; the store apps' Hermes has none. */
export type Sha256 = (data: Uint8Array) => Promise<ArrayBufferLike>;

/** Web Crypto's SHA-256. `crypto` is read when this runs, so an engine without it fails only if it is used. */
export const webSha256: Sha256 = (data) => crypto.subtle.digest("SHA-256", new Uint8Array(data));

/** The SHA-256 of `text` as 64 lowercase hex characters. */
export async function sha256Hex(text: string, sha256: Sha256): Promise<string> {
  const digest = await sha256(new TextEncoder().encode(text));

  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The ID of a push subscription: the SHA-256 of its endpoint as 64 lowercase hex characters.
 * The Worker and the browser both derive it, so it must stay a pure function of the endpoint:
 * the client puts it in the path, and the Worker refuses a path that does not match the body.
 * The digest is a parameter so the store apps can supply theirs.
 */
export function pushSubscriptionIdOf(endpoint: string, sha256: Sha256): Promise<string> {
  return sha256Hex(endpoint, sha256);
}
