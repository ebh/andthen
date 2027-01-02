import { generateCookie, getCookie } from "hono/cookie";

import { DEVICE_TOKEN_HEADER, deviceTokenSchema } from "../../shared/deviceToken";
import { BROWSER_TOKEN_MAX_AGE_SECONDS } from "../config";
import { ApiError, type AppContext } from "./http";

interface CookieSettings {
  name: string;
  secure: boolean;
}

/** The request's device token, or null when it carries none. `deviceTokenFrom` has the rules. */
export function readDeviceToken(c: AppContext): string | null {
  return deviceTokenFrom({
    header: c.req.header(DEVICE_TOKEN_HEADER),
    cookie: getCookie(c, cookieSettings(c.req.url).name),
  });
}

/**
 * The device token a request carries, or null when it carries none. The `X-Device-Token` header
 * decides alone: a client that sends it never has its cookie read, because a native HTTP client
 * may keep a cookie store of its own. A header that is present but malformed, an empty one
 * included, is `bad_request`, so it can't pass for "no token". Without the header the cookie
 * decides.
 */
export function deviceTokenFrom({
  header,
  cookie,
}: {
  header: string | undefined;
  cookie: string | undefined;
}): string | null {
  if (header !== undefined) {
    const parsed = deviceTokenSchema.safeParse(header);
    if (!parsed.success) {
      throw new ApiError("bad_request");
    }

    return parsed.data;
  }

  return cookie === undefined || cookie === "" ? null : cookie;
}

/**
 * The request's device token. A request with none gets a new one in a `Set-Cookie` header, so
 * only a request without the header can be given a cookie.
 */
export function readOrIssueDeviceToken(c: AppContext): string {
  const existing = readDeviceToken(c);
  if (existing !== null) {
    return existing;
  }

  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  c.header("Set-Cookie", browserTokenCookie(token, c.req.url), { append: true });

  return token;
}

/** The full `Set-Cookie` value that gives a browser its device token. */
export function browserTokenCookie(token: string, requestUrl: string): string {
  const { name, secure } = cookieSettings(requestUrl);

  return generateCookie(name, token, {
    httpOnly: true,
    secure,
    sameSite: "Lax",
    path: "/",
    maxAge: BROWSER_TOKEN_MAX_AGE_SECONDS,
  });
}

/** Takes the device token cookie back from a browser. A store app keeps none. */
export function expireBrowserToken(c: AppContext): void {
  const { name, secure } = cookieSettings(c.req.url);
  const cookie = generateCookie(name, "", {
    httpOnly: true,
    secure,
    sameSite: "Lax",
    path: "/",
    maxAge: 0,
  });
  c.header("Set-Cookie", cookie, { append: true });
}

/** Only the hash is stored, so a leaked database can't be used to act as a participant. */
export function hashBrowserToken(token: string): Promise<string> {
  return sha256Hex(token);
}

/** What is stored of a pass or a code, and what an app shows of the secret it keeps. */
export function hashHandoverSecret(secret: string): Promise<string> {
  return sha256Hex(secret);
}

/** What is kept of a deleted account's Clerk user ID. */
export function hashClerkUserId(clerkUserId: string): Promise<string> {
  return sha256Hex(clerkUserId);
}

/**
 * `__Host-` pins the cookie to this host over HTTPS. WebKit drops it over plain HTTP, so
 * `http://localhost` (dev) gets a plain cookie without `Secure`.
 */
function cookieSettings(requestUrl: string): CookieSettings {
  const { protocol, hostname } = new URL(requestUrl);

  return protocol === "http:" && hostname === "localhost"
    ? { name: "andthen_bt", secure: false }
    : { name: "__Host-andthen_bt", secure: true };
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));

  return toHex(new Uint8Array(digest));
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
