import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { createPageScroller } from "../../client/services/pageScroller";
import { PageScroll } from "./PageScroll";
import { renderPage } from "../testing/testRender";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);

describe("PageScroll", () => {
  // Pins that a browser's reader can catch the page while it glides, and is then left where they are.
  it.each([
    { title: "a wheel", move: fireEvent.wheel },
    { title: "a finger", move: fireEvent.touchMove },
  ])("ends the page's own scroll once $title moves it", ({ move }) => {
    const scroller = createPageScroller();
    renderPage(
      <PageScroll scroller={scroller}>
        <p>the page</p>
      </PageScroll>,
    );
    scroller.moved({ viewportHeight: 600, contentHeight: 2000 });
    scroller.scrollTo(1400, true);
    expect(scroller.isScrollingItself()).toBe(true);

    move(screen.getByText("the page"));

    expect(scroller.isScrollingItself()).toBe(false);
  });

  it("reports how far the page has scrolled", () => {
    const onScrollPosition = vi.fn<(position: object) => void>();
    renderPage(
      <PageScroll onScrollPosition={onScrollPosition}>
        <p>the page</p>
      </PageScroll>,
    );

    const scroller = [...document.querySelectorAll("div")].find(
      (element) => getComputedStyle(element).overflowY === "auto",
    );
    expect(scroller).toBeDefined();
    fireEvent.scroll(scroller ?? document.body, { target: { scrollTop: 120 } });

    expect(onScrollPosition).toHaveBeenLastCalledWith(expect.objectContaining({ y: 120 }));
  });
});
