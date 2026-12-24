import { afterEach, describe, expect, it, vi } from "vitest";

import appConfig from "../../app.config.ts";

const appJson = {
  name: "And then",
  slug: "andthen",
  ios: { bundleIdentifier: "page.andthen.app" },
  plugins: ["expo-router", "expo-secure-store"],
};

function configFor(origin: string | undefined) {
  vi.stubEnv("EXPO_PUBLIC_API_ORIGIN", origin);

  return appConfig({
    config: appJson,
    projectRoot: ".",
    staticConfigPath: null,
    packageJsonPath: null,
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("app.config.ts", () => {
  it("claims the Worker's host for universal links and keeps what app.json sets", () => {
    const config = configFor("https://app.andthen.page");

    expect(config.ios?.associatedDomains).toEqual(["applinks:app.andthen.page"]);
    expect(config.ios?.bundleIdentifier).toBe("page.andthen.app");
  });

  it("claims nothing for a local http Worker", () => {
    expect(configFor("http://localhost:8787").ios?.associatedDomains).toBeUndefined();
  });

  it("claims nothing when eas-cli reads the config with no origin set", () => {
    expect(configFor(undefined).ios?.associatedDomains).toBeUndefined();
  });

  // Pins that the web setting stays out of a store build, whose fingerprint it would change.
  it("puts every page in the first download of a web export, and changes nothing else", () => {
    vi.stubEnv("WEB_EXPORT", "1");

    expect(configFor(undefined).plugins).toEqual([
      ["expo-router", { asyncRoutes: { web: false } }],
      "expo-secure-store",
    ]);

    vi.stubEnv("WEB_EXPORT", undefined);

    expect(configFor(undefined).plugins).toEqual(appJson.plugins);
  });

  it("throws when the origin has a path", () => {
    expect(() => configFor("https://app.andthen.page/x")).toThrow(/EXPO_PUBLIC_API_ORIGIN/);
  });

  it("throws when app.json has no name or slug", () => {
    vi.stubEnv("EXPO_PUBLIC_API_ORIGIN", "https://app.andthen.page");

    expect(() =>
      appConfig({ config: {}, projectRoot: ".", staticConfigPath: null, packageJsonPath: null }),
    ).toThrow(/name and slug/);
  });
});
