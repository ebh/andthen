import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { z } from "zod";

// `@expo/fingerprint` is not a direct dependency, so it is found through `expo-updates`, which
// runs it. A skip name that is not one of its `SourceSkips` is ignored without a warning, and the
// source it should skip is hashed again.
const requireFromExpoUpdates = createRequire(
  createRequire(import.meta.url).resolve("expo-updates/package.json"),
);
const SourceSkips = z
  .object({ SourceSkips: z.record(z.string(), z.union([z.string(), z.number()])) })
  .parse(requireFromExpoUpdates("@expo/fingerprint")).SourceSkips;
const config = z
  .object({ sourceSkips: z.array(z.string()) })
  .parse(createRequire(import.meta.url)("../../fingerprint.config.cjs"));

function unknownSkipNames(names: string[]): string[] {
  return names.filter((name) => typeof SourceSkips[name] !== "number");
}

describe("fingerprint.config.cjs", () => {
  it("names only sources that @expo/fingerprint knows how to skip", () => {
    expect(unknownSkipNames(config.sourceSkips)).toEqual([]);
  });

  it("skips exactly the balanced preset plus the package.json scripts and .gitignore", () => {
    expect(config.sourceSkips).toEqual([
      "PackageJsonScriptsAll",
      "PackageJsonAndroidAndIosScriptsIfNotContainRun",
      "ExpoConfigVersions",
      "ExpoConfigRuntimeVersionIfString",
      "EasJson",
      "Easignore",
      "AutolinkingConfigPaths",
      "GitIgnore",
    ]);
  });

  it("catches a misspelt name, and a number that is only the enum's reverse lookup", () => {
    expect(unknownSkipNames(["PackageJsonScriptsAl", "GitIgnore", "8"])).toEqual([
      "PackageJsonScriptsAl",
      "8",
    ]);
  });
});
