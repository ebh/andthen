// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderPage } from "./testRender";
import { UpdateRequired } from "./UpdateRequired.native";

vi.mock("expo-router", async () => (await import("./routerStub")).routerStub);

describe("UpdateRequired on native", () => {
  // Pins that the store apps show the message with no button: pressing "Update now" there would
  // reach the browser-only reload and throw.
  it("tells the reader to install the latest version and offers no button", () => {
    renderPage(<UpdateRequired />);

    expect(screen.getByRole("heading", { name: "Update to continue" })).toBeInTheDocument();
    expect(screen.getByText("Install the latest version of the app to carry on.")).toBeVisible();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
