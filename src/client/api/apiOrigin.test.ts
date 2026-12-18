import { describe, expect, it } from "vitest";

import { parseApiOrigin } from "./apiOrigin";

describe("parseApiOrigin", () => {
  it.each(["https://app.andthen.page", "https://example.com:8443"])(
    "accepts the origin %s in a release build",
    (origin) => {
      expect(parseApiOrigin(origin, false)).toBe(origin);
    },
  );

  it("accepts the local Worker's http origin in a development build", () => {
    expect(parseApiOrigin("http://localhost:8787", true)).toBe("http://localhost:8787");
  });

  // A release build that fell back to the committed local value would start, then fail every
  // request; this pins that it stops at start-up instead.
  it("throws for an http origin in a release build", () => {
    expect(() => parseApiOrigin("http://localhost:8787", false)).toThrow(/https origin/);
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["not a URL", "app.andthen.page"],
    ["a trailing slash", "https://app.andthen.page/"],
    ["a path", "https://app.andthen.page/api"],
    ["a query", "https://app.andthen.page?x=1"],
    ["credentials", "https://user@app.andthen.page"],
    ["another scheme", "ftp://app.andthen.page"],
    ["not a string", 42],
  ])("throws, naming the variable, for %s", (_name, value) => {
    expect(() => parseApiOrigin(value, true)).toThrow(/EXPO_PUBLIC_API_ORIGIN/);
  });
});
