import { expect, it, vi } from "vitest";

import { startAppInstall } from "./client/services/appInstall";

vi.mock("expo-router/entry", () => ({}));
vi.mock("./client/services/appInstall", () => ({ startAppInstall: vi.fn<() => void>() }));

// Pins that the web app listens for the browser's install offer as it loads. Without it the offer
// can fire before a component mounts, and the install button never shows.
it("starts listening for the install offer as the web bundle loads", async () => {
  await import("./entry");

  expect(startAppInstall).toHaveBeenCalledOnce();
});
