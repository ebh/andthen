// Expo's native fingerprint decides which installed builds accept an over-the-air update, so a
// changed hash costs a TestFlight build. This list is Expo's "balanced" preset plus two more
// skips: `package.json` scripts and `.gitignore` never reach native code, and hashing them forced
// a new build for every tooling change. Names are strings so this file needs no import of
// `@expo/fingerprint`, which is not a direct dependency. Expo reads only `.js` and `.cjs`.
module.exports = {
  sourceSkips: [
    "PackageJsonScriptsAll",
    "PackageJsonAndroidAndIosScriptsIfNotContainRun",
    "ExpoConfigVersions",
    "ExpoConfigRuntimeVersionIfString",
    "EasJson",
    "Easignore",
    "AutolinkingConfigPaths",
    "GitIgnore",
  ],
};
