import { describe, expect, it } from "vitest";

import { builtAppDir, cacheDir, maestroBinary, maestroDir } from "./cachePaths.ts";

describe("cache paths", () => {
  it("keep everything under the user's cache folder", () => {
    expect(cacheDir("/home/me")).toBe("/home/me/Library/Caches/andthen");
  });

  it("keep each Maestro version in its own folder", () => {
    expect(maestroDir("/home/me", "2.13.0")).toBe("/home/me/Library/Caches/andthen/maestro/2.13.0");
    expect(maestroDir("/home/me", "2.14.0")).not.toBe(maestroDir("/home/me", "2.13.0"));
  });

  it("find the Maestro executable inside its folder", () => {
    expect(maestroBinary("/home/me", "2.13.0")).toBe(
      "/home/me/Library/Caches/andthen/maestro/2.13.0/maestro/bin/maestro",
    );
  });

  it("keep each native fingerprint's build in its own folder", () => {
    expect(builtAppDir("/home/me", "development-client", "abc123")).toBe(
      "/home/me/Library/Caches/andthen/builds/abc123",
    );
    expect(builtAppDir("/home/me", "release-shell", "abc123")).toBe(
      "/home/me/Library/Caches/andthen/builds/abc123-release-shell",
    );
  });
});
