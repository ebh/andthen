// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { UpdateRequired } from "./UpdateRequired";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
const platform = vi.hoisted(() => ({
  os: "ios",
  updateReady: false,
  openURL: vi.fn<(url: string) => Promise<void>>(),
}));
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Platform: {
    get OS() {
      return platform.os;
    },
  },
  Linking: { openURL: platform.openURL },
}));
// Stands in for the platform file Metro picks in a store app.
vi.mock(
  "../../client/platform/platformUpdateRequired",
  async () => await import("../../client/platform/platformUpdateRequired.native"),
);
vi.mock("../../client/platform/platformAppUpdate", () => ({
  useAppUpdate: () => ({
    updateReady: platform.updateReady,
    applyUpdate: vi.fn<() => Promise<void>>(),
    checkForUpdate: vi.fn<() => Promise<void>>(),
  }),
}));

afterEach(() => {
  platform.os = "ios";
  platform.updateReady = false;
  platform.openURL.mockReset();
});

describe("UpdateRequired in a store app", () => {
  // Pins only the wiring: the store app's update state reaches the screen. The screen's own
  // behaviour is tested in UpdateRequiredScreen.test.tsx.
  it("shows the update screen with the store app's update state", () => {
    platform.updateReady = true;
    renderPage(<UpdateRequired />);

    expect(screen.getByRole("button", { name: "Update now" })).toBeVisible();
  });

  // Pins that the iPhone app opens its own App Store page, not a search or the web listing.
  it("opens the App Store page on iOS", async () => {
    platform.openURL.mockResolvedValue();
    renderPage(<UpdateRequired />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Open the App Store" }));

    expect(platform.openURL).toHaveBeenCalledWith("https://apps.apple.com/app/id6846195400");
  });

  // Pins that Android gets no store button: its store page is not there yet (#121).
  it("offers no store button on Android", () => {
    platform.os = "android";
    renderPage(<UpdateRequired />);

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
