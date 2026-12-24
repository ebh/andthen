import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { UpdateRequired } from "./UpdateRequired";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
const applyAppUpdate = vi.hoisted(() => vi.fn<() => Promise<void>>().mockResolvedValue());
vi.mock("../../client/services/appUpdate", () => ({ applyAppUpdate }));

describe("UpdateRequired in a browser", () => {
  // Pins that the browser offers the update at once, without waiting for one: a reload is
  // all a refused page needs, so it never shows the store apps' "install" text or store button.
  it("offers to update now and applies the update on press", async () => {
    renderPage(<UpdateRequired />);

    expect(screen.getByRole("heading", { name: "Update to carry on" })).toBeVisible();
    expect(screen.queryByText(/Install the latest one/)).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Update now" }));

    expect(applyAppUpdate).toHaveBeenCalledTimes(1);
  });
});
