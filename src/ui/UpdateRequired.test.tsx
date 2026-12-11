// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderPage } from "./testRender";
import { UpdateRequired } from "./UpdateRequired.native";

vi.mock("expo-router", async () => (await import("./routerStub")).routerStub);
vi.mock("../client/platformAppUpdate", () => ({
  useAppUpdate: () => ({
    updateReady: true,
    applyUpdate: vi.fn<() => Promise<void>>(),
    checkForUpdate: vi.fn<() => Promise<void>>(),
  }),
}));

describe("UpdateRequired on native", () => {
  // Pins only the wiring: the store app's update state reaches the screen. The screen's own
  // behaviour is tested in UpdateRequiredScreen.test.tsx.
  it("shows the update screen with the store app's update state", () => {
    renderPage(<UpdateRequired />);

    expect(screen.getByRole("button", { name: "Update now" })).toBeVisible();
  });
});
