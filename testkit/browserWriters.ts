import { join } from "node:path";

import type { Browser, Page } from "@playwright/test";

// Several writers in real browsers against a running `pnpm dev`, for a manual check. The
// Playwright specs in `e2e/web/` have their own helpers and start their own server. This module
// runs under Node and imports Playwright only for its types, so a caller launches the browser.

/** The code Clerk's test mode accepts for a `+clerk_test` address, on the development instance. */
export const SIGN_IN_CODE = "424242";

/**
 * The device token cookie on `http://localhost`. The Worker names it `__Host-andthen_bt` anywhere
 * else (`src/worker/http/cookies.ts`), and `docs/constraints.md` says why.
 */
export const LOCAL_TOKEN_COOKIE = "andthen_bt";

/** The first visit waits for Metro to bundle the app, which can take well over Playwright's 30 seconds. */
const FIRST_LOAD_TIMEOUT_MS = 60_000;

export interface Viewport {
  width: number;
  height: number;
}

export type ColorScheme = "light" | "dark";

export interface ScreenshotVariant extends Viewport {
  /** The part of the file name that tells the variants apart: `phone-light`. */
  label: string;
  colorScheme: ColorScheme;
}

const PHONE: Viewport = { width: 375, height: 800 };
const DESKTOP: Viewport = { width: 1280, height: 800 };

/** The four sizes and themes a screen is judged at: a 375px phone and a desktop, light and dark. */
export const SCREENSHOT_VARIANTS: readonly ScreenshotVariant[] = [
  { label: "phone-light", ...PHONE, colorScheme: "light" },
  { label: "phone-dark", ...PHONE, colorScheme: "dark" },
  { label: "desktop-light", ...DESKTOP, colorScheme: "light" },
  { label: "desktop-dark", ...DESKTOP, colorScheme: "dark" },
];

/**
 * The cookie that makes a browser context the writer `deviceToken` belongs to, which a page script
 * can only do in a browser that has no token yet. Only for a development origin on `localhost`.
 */
export function deviceTokenCookie(
  origin: string,
  deviceToken: string,
): { name: string; value: string; url: string } {
  const { protocol, hostname } = new URL(origin);
  if (protocol !== "http:" || hostname !== "localhost") {
    throw new Error(`A device token cookie can only be set for http://localhost, not ${origin}.`);
  }

  return { name: LOCAL_TOKEN_COOKIE, value: deviceToken, url: origin };
}

/** `<name>-<variant label>.png` in `directory`. */
export function screenshotPath(
  directory: string,
  name: string,
  variant: ScreenshotVariant,
): string {
  return join(directory, `${name}-${variant.label}.png`);
}

export interface WriterOptions {
  origin: string;
  /** The writer's device token. Without one the writer is a visitor and the Worker issues one. */
  deviceToken?: string;
  viewport?: Viewport;
}

/**
 * A writer is a page in its own browser context, so it has its own cookie jar: one context is one
 * writer, as in the specs. With a `deviceToken` it is that writer from its first request.
 */
export async function openWriter(browser: Browser, options: WriterOptions): Promise<Page> {
  const { origin, deviceToken, viewport } = options;
  const context = await browser.newContext({
    baseURL: origin,
    ...(viewport === undefined ? {} : { viewport }),
  });
  context.setDefaultTimeout(FIRST_LOAD_TIMEOUT_MS);
  context.setDefaultNavigationTimeout(FIRST_LOAD_TIMEOUT_MS);
  if (deviceToken !== undefined) {
    await context.addCookies([deviceTokenCookie(origin, deviceToken)]);
  }

  return context.newPage();
}

/**
 * Signs the page in through Clerk's own form, as a person does. The address must be a test address
 * (`+clerk_test`) of a user with no password, which Clerk sends a code to, and the code is
 * `SIGN_IN_CODE`. Done when the home page opens, once adding the device's stories to the
 * account has finished or been given up on.
 */
export async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/sign-in");
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(email);
  // Clerk shows the code boxes before it has sent the code, and a code typed in that gap is
  // refused ("You need to send a verification code before attempting to verify"). The code is
  // sent when Clerk's `prepare_first_factor` call answers, so the page waits for that.
  const [codeRequest] = await Promise.all([
    page.waitForResponse((response) => response.url().includes("prepare_first_factor")),
    page.getByRole("button", { name: "Continue", exact: true }).click(),
  ]);
  if (!codeRequest.ok()) {
    throw new Error(
      `Clerk would not send the sign-in code: it answered ${codeRequest.status().toString()}.`,
    );
  }
  await page.getByText(/Resend \(\d+\)/).waitFor();
  await page.keyboard.type(SIGN_IN_CODE);
  await page.waitForURL(({ pathname }) => pathname === "/");
}

/**
 * Takes one screenshot per variant of whatever the page shows, and returns the files. The theme
 * follows the page's colour scheme, so each variant is the same screen as that reader sees it.
 */
export async function screenshotVariants(
  page: Page,
  directory: string,
  name: string,
): Promise<string[]> {
  const taken: string[] = [];
  // One at a time: each variant resizes the page that the next one shoots.
  await SCREENSHOT_VARIANTS.reduce(async (previous, variant) => {
    await previous;
    await page.setViewportSize({ width: variant.width, height: variant.height });
    await page.emulateMedia({ colorScheme: variant.colorScheme });
    const path = screenshotPath(directory, name, variant);
    await page.screenshot({ path, fullPage: false });
    taken.push(path);
  }, Promise.resolve());

  return taken;
}
