import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { LegalLink } from "./LegalLink";

const openLegalPage = vi.hoisted(() => vi.fn<(url: string) => void>());
vi.mock("../../client/platform/platformLegalPage", () => ({ openLegalPage }));

describe("LegalLink where the app opens legal pages itself", () => {
  // An `href` there would open the system browser as well.
  it("opens the page on a press, with no href", async () => {
    renderPage(<LegalLink id="privacy-policy" label="privacy policy" />);

    const link = screen.getByText("privacy policy");
    await userEvent.setup().click(link);

    expect(openLegalPage).toHaveBeenCalledExactlyOnceWith("/legal/privacy-policy");
    expect(link).not.toHaveAttribute("href");
  });
});
