import { configDefaults, defineConfig } from "vitest/config";

// Stryker runs from a sandbox under the gitignored .stryker-tmp, where git lists no tracked files,
// so the tools tests that read the repo fail there. Stryker mutates only src, so it skips them.
const underStryker = process.env.STRYKER_MUTATOR_WORKER !== undefined;

export default defineConfig({
  resolve: {
    // The Expo UI under src/ui renders on react-native-web in jsdom, as the web export does.
    alias: { "react-native": "react-native-web" },
  },
  test: {
    environment: "node",
    setupFiles: ["src/client/testing/testSetup.ts", "src/ui/testing/testSetup.ts"],
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts", "testkit/**/*.test.ts"],
          exclude: [
            ...configDefaults.exclude,
            "src/**/*.integration.test.ts",
            "src/**/*.jsdom.test.ts",
          ],
        },
      },
      {
        extends: true,
        test: {
          name: "component",
          include: ["src/**/*.test.tsx", "src/**/*.jsdom.test.ts"],
          environment: "jsdom",
        },
      },
      {
        extends: true,
        test: { name: "integration", include: ["src/**/*.integration.test.ts"] },
      },
      ...(underStryker
        ? []
        : [
            {
              extends: true,
              test: { name: "tools", include: ["tools/**/*.test.ts"] },
            },
          ]),
    ],
    coverage: {
      provider: "v8",
      include: ["src/ui/**/*.{ts,tsx}"],
      exclude: [
        "**/*.test.{ts,tsx}",
        "src/ui/testing/routerStub.tsx",
        "src/ui/testing/clerkStub.ts",
        "src/ui/testing/testRender.tsx",
        "src/ui/testing/testScreen.ts",
        "src/ui/testing/testSetup.ts",
      ],
      reporter: ["text"],
      thresholds: { perFile: true, lines: 95, branches: 75 },
    },
    server: {
      // Inlined so the alias above also reaches the `react-native` imports inside these packages.
      deps: { inline: [/tamagui/, /react-native-web/] },
    },
  },
});
