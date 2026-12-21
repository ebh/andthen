import { describe, expect, it } from "vitest";

import {
  deviceTokenCookie,
  LOCAL_TOKEN_COOKIE,
  SCREENSHOT_VARIANTS,
  screenshotPath,
} from "./browserWriters.ts";

const TOKEN = "ab".repeat(32);

describe("deviceTokenCookie", () => {
  it("names the plain cookie the Worker reads on http://localhost, whatever the port", () => {
    expect(deviceTokenCookie("http://localhost:5173", TOKEN)).toEqual({
      name: LOCAL_TOKEN_COOKIE,
      value: TOKEN,
      url: "http://localhost:5173",
    });
  });

  it.each([["https://localhost:5173"], ["http://127.0.0.1:5173"], ["https://andthen.page"]])(
    "refuses %s, where the Worker would read a different cookie",
    (origin) => {
      expect(() => deviceTokenCookie(origin, TOKEN)).toThrow("http://localhost");
    },
  );
});

describe("SCREENSHOT_VARIANTS", () => {
  it("covers a 375px phone and a desktop, each light and dark, with distinct labels", () => {
    expect(
      SCREENSHOT_VARIANTS.map(({ label, width, colorScheme }) => [label, width, colorScheme]),
    ).toEqual([
      ["phone-light", 375, "light"],
      ["phone-dark", 375, "dark"],
      ["desktop-light", 1280, "light"],
      ["desktop-dark", 1280, "dark"],
    ]);
  });
});

describe("screenshotPath", () => {
  it("names the file for what it shows and the variant", () => {
    const [phoneLight] = SCREENSHOT_VARIANTS;
    if (phoneLight === undefined) {
      throw new Error("no variants");
    }

    expect(screenshotPath("/out", "story-holder", phoneLight)).toBe(
      "/out/story-holder-phone-light.png",
    );
  });
});
