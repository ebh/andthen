// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { UpdateRequired } from "./UpdateRequired";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
const appUpdate = vi.hoisted(() => ({ applyUpdate: vi.fn<() => Promise<void>>() }));
vi.mock("../../client/platform/platformAppUpdate", () => ({
  useAppUpdate: () => ({ updateReady: false, ...appUpdate }),
}));

describe("UpdateRequired in a browser", () => {
  // Pins that the browser offers the update at once, whatever the update state says: a reload is
  // all a refused page needs, so it never shows the store apps' "install" text or store button.
  it("offers to update now and applies the update on press", async () => {
    renderPage(<UpdateRequired />);

    expect(screen.getByRole("heading", { name: "Update to continue" })).toBeVisible();
    expect(screen.queryByText(/Install the latest version/)).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Update now" }));

    expect(appUpdate.applyUpdate).toHaveBeenCalledTimes(1);
  });
});
