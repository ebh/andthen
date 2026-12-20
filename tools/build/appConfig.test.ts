import { afterEach, describe, expect, it, vi } from "vitest";

import appConfig from "../../app.config.ts";

const appJson = {
  name: "And then",
  slug: "andthen",
  ios: { bundleIdentifier: "page.andthen.app" },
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
