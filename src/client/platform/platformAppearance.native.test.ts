import { expect, it, vi } from "vitest";

const setColorScheme = vi.hoisted(() => vi.fn<(scheme: string) => void>());
const stored = vi.hoisted(() => ({ appearance: "dark" }));
vi.mock("react-native", () => ({
  Appearance: { setColorScheme },
  Settings: { get: () => stored.appearance },
}));
vi.mock("expo-router/entry", () => ({}));
vi.mock("@tamagui/native/setup-expo-ui-menu", () => ({}));
vi.mock("./platformAppearance", () => import("./platformAppearance.native"));
vi.mock("./platformDeviceStorage", () => import("./platformDeviceStorage.native"));

// Pins that menus, alerts and the status bar match the app from its first screen. Without it they
// follow the system after a relaunch, while the app's own pages keep the chosen appearance.
it.each([
  ["dark", "dark"],
  ["system", "auto"],
])("gives the system a stored %s as %s when a store app starts", async (appearance, scheme) => {
  stored.appearance = appearance;
  vi.resetModules();

  await import("../../entry.native");

  expect(setColorScheme).toHaveBeenLastCalledWith(scheme);
});
