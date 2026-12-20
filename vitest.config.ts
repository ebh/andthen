import { configDefaults, defineConfig } from "vitest/config";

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
          include: ["src/**/*.test.ts"],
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
      {
        extends: true,
        test: { name: "tools", include: ["scripts/**/*.test.ts"] },
      },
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
