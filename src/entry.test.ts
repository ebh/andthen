import { expect, it, vi } from "vitest";

import { appearanceSetting } from "./client/services/appearanceSetting";
import { startAppInstall } from "./client/services/appInstall";

vi.mock("expo-router/entry", () => ({}));
vi.mock("./client/services/appInstall", () => ({ startAppInstall: vi.fn<() => void>() }));
vi.mock("./client/services/appearanceSetting", () => ({
  appearanceSetting: { start: vi.fn<() => void>() },
}));

// Pins that the web app listens for the browser's install offer as it loads. Without it the offer
// can fire before a component mounts, and the install button never shows. Pins too that a tab follows
// an appearance chosen in another one.
it("starts following the install offer and the appearance as the web bundle loads", async () => {
  await import("./entry");

  expect(startAppInstall).toHaveBeenCalledOnce();
  expect(appearanceSetting.start).toHaveBeenCalledOnce();
});
