import { describe, expect, it } from "vitest";

import { devAppLink, devDeviceTokenFromUrl, devWebLink } from "./devDeviceTokenLink.ts";

const TOKEN = "ab".repeat(32);

describe("devDeviceTokenFromUrl", () => {
  // Pins that both link shapes round-trip. Without it a link the seed prints could open the app
  // as a stranger and the story would look like it had no seeded state.
  it.each([
    ["a web link", devWebLink("http://localhost:5173", "abc12", TOKEN)],
    ["an app link", devAppLink("abc12", TOKEN)],
  ])("reads the token from %s", (_name, link) => {
    expect(devDeviceTokenFromUrl(link)).toBe(TOKEN);
  });

  // Pins that a link with no usable token changes nothing. Taking a malformed value would make
  // every request fail with 400.
  it.each([
    ["no URL", null],
    ["not a URL", "abc12"],
    ["a link without the parameter", "andthen://abc12"],
    ["a malformed token", "andthen://abc12?devDeviceToken=short"],
    ["an upper-case token", `andthen://abc12?devDeviceToken=${TOKEN.toUpperCase()}`],
  ])("returns null for %s", (_name, url) => {
    expect(devDeviceTokenFromUrl(url)).toBeNull();
  });
});

describe("links", () => {
  it("puts the story ID in the path and the token in the query", () => {
    expect(devWebLink("http://localhost:5173", "abc12", TOKEN)).toBe(
      `http://localhost:5173/abc12?devDeviceToken=${TOKEN}`,
    );
    expect(devAppLink("abc12", TOKEN)).toBe(`andthen://abc12?devDeviceToken=${TOKEN}`);
  });
});
