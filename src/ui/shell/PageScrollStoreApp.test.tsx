import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { createPageScroller } from "../../client/services/pageScroller";
import { renderPage } from "../testing/testRender";
import { PageScroll } from "./PageScroll";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
// A browser never says a drag began, so this stands in for the store app's scroll view.
vi.mock("tamagui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("tamagui")>()),
  ScrollView: ({ onScrollBeginDrag }: { onScrollBeginDrag: () => void }) =>
    createElement("button", { type: "button", onClick: onScrollBeginDrag }, "drag"),
}));

describe("PageScroll in a store app", () => {
  // Pins that a person who takes hold of a page that is scrolling itself takes it over. Without it
  // their first movement would be read as the page's own and ignored.
  it("gives the page to the person who drags it", async () => {
    const scroller = createPageScroller();
    scroller.scrollTo(200, true);
    renderPage(
      <PageScroll scroller={scroller}>
        <p>the page</p>
      </PageScroll>,
    );
    expect(scroller.isScrollingItself()).toBe(true);

    await userEvent.setup().click(screen.getByRole("button", { name: "drag" }));

    expect(scroller.isInHand()).toBe(true);
    expect(scroller.isScrollingItself()).toBe(false);
  });
});
