// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Share } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InviteLink } from "./InviteLink";
import { renderPage } from "./testRender";

// Stands in for storeAppConnection.native.ts, which Node cannot load. Pins that a store app offers the
// system share sheet instead of the clipboard.
vi.mock("../client/storeAppConnection", () => ({
  storeAppConnection: {
    origin: "https://app.andthen.page",
    deviceToken: () => Promise.resolve("ab".repeat(32)),
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("InviteLink in a store app", () => {
  it("shares the link, reports a failed share until the next one works, and ignores a cancel", async () => {
    const share = vi
      .spyOn(Share, "share")
      .mockResolvedValue({ action: "sharedAction", activityType: undefined });
    renderPage(<InviteLink url="https://app.andthen.page/abc12" />);
    const user = userEvent.setup();

    expect(screen.queryByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Share link" }));
    expect(share).toHaveBeenCalledWith({ message: "https://app.andthen.page/abc12" });
    expect(screen.queryByText(/Couldn't/)).not.toBeInTheDocument();

    share.mockRejectedValueOnce(new Error("unavailable"));
    await user.click(screen.getByRole("button", { name: "Share link" }));
    expect(
      await screen.findByText("Couldn't open the share sheet. Try again."),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Share link" }));
    expect(screen.queryByText(/Couldn't/)).not.toBeInTheDocument();

    share.mockResolvedValueOnce({ action: "dismissedAction", activityType: undefined });
    await user.click(screen.getByRole("button", { name: "Share link" }));
    expect(screen.queryByText(/Couldn't/)).not.toBeInTheDocument();
  });
});
