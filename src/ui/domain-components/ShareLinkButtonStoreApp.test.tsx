// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Share } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { ShareLinkButton } from "./ShareLinkButton";

// Stands in for the platform file Metro picks in a store app. Pins that a store app offers the
// system share sheet instead of the clipboard.
vi.mock(
  "../../client/platform/platformShareLink",
  async () => await import("../../client/platform/platformShareLink.native"),
);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ShareLinkButton in a store app", () => {
  it("shares the link, reports a failed share until the next one works, and ignores a cancel", async () => {
    const share = vi
      .spyOn(Share, "share")
      .mockResolvedValue({ action: "sharedAction", activityType: undefined });
    renderPage(<ShareLinkButton url="https://app.andthen.page/abc12" />);
    const user = userEvent.setup();

    expect(screen.queryByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Share link" }));
    expect(share).toHaveBeenCalledWith({ message: "https://app.andthen.page/abc12" });
    expect(screen.queryByText(/Couldn’t/)).not.toBeInTheDocument();

    share.mockRejectedValueOnce(new Error("unavailable"));
    await user.click(screen.getByRole("button", { name: "Share link" }));
    expect(
      await screen.findByText("Couldn’t open the share sheet. Try again."),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Share link" }));
    expect(screen.queryByText(/Couldn’t/)).not.toBeInTheDocument();

    share.mockResolvedValueOnce({ action: "dismissedAction", activityType: undefined });
    await user.click(screen.getByRole("button", { name: "Share link" }));
    expect(screen.queryByText(/Couldn’t/)).not.toBeInTheDocument();
  });
});
