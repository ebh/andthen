import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { startPlatformErrorReporting } from "./client/platform/platformErrorReporting";
import { startAppInstall } from "./client/services/appInstall";

vi.mock("expo-router/entry", () => ({}));
vi.mock("./client/platform/platformErrorReporting", () => ({
  startPlatformErrorReporting: vi.fn<(projectToken: string) => void>(),
}));
vi.mock("./client/platform/platformDeviceStorage", () => ({
  deviceStorage: { read: () => null, write: () => undefined },
}));
vi.mock("./client/services/appInstall", () => ({ startAppInstall: vi.fn<() => void>() }));

// Each test loads the entry afresh, so that neither depends on which runs first.
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

// Pins that the web app listens for the browser's install offer as it loads. Without it the offer
// can fire before a component mounts, and the install button never shows.
it("starts listening for the install offer as the web bundle loads", async () => {
  await import("./entry");

  expect(startAppInstall).toHaveBeenCalledOnce();
});

// Pins that error reports start as the web app loads, for the project the build names.
it("starts error reports as the web bundle loads", async () => {
  vi.stubEnv("EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test");
  await import("./entry");

  expect(startPlatformErrorReporting).toHaveBeenCalledExactlyOnceWith("phc_test");
});
