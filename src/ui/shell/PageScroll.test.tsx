import { fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { createPageScroller } from "../../client/services/pageScroller";
import { PageScroll } from "./PageScroll";
import { renderPage, scrollingElement } from "../testing/testRender";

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

  it("opens where its reader left it, and lets them scroll away from there", () => {
    renderPage(<PageThatChanges />);
    const scroller = scrollingElement();
    expect(scroller.scrollTop).toBe(340);

    fireEvent.scroll(scroller, { target: { scrollTop: 20 } });
    fireEvent.click(screen.getByText("unchanged"));

    expect(screen.getByText("changed")).toBeInTheDocument();
    expect(scroller.scrollTop).toBe(20);
  });

  // Pins that a page still short of its place doesn't move under someone who has started to use it.
  it.each([
    { title: "a touch", start: fireEvent.touchStart },
    { title: "a wheel", start: fireEvent.wheel },
    { title: "a key", start: fireEvent.keyDown },
    { title: "a mouse button", start: fireEvent.pointerDown },
  ])("stops going back at $title", async ({ start }) => {
    const onScrollPosition = vi.fn<(position: object) => void>();
    renderPage(
      <PageScroll startAt={340} onScrollPosition={onScrollPosition}>
        <p>the page</p>
      </PageScroll>,
    );
    const scroller = scrollingElement();
    fireEvent.scroll(scroller, { target: { scrollTop: 100 } });
    expect(onScrollPosition).not.toHaveBeenCalledWith(expect.objectContaining({ y: 100 }));

    start(screen.getByText("the page"));
    fireEvent.scroll(scroller, { target: { scrollTop: 101 } });

    // A scroll that follows another closely is reported a moment late.
    await waitFor(() => {
      expect(onScrollPosition).toHaveBeenLastCalledWith(expect.objectContaining({ y: 101 }));
    });
  });

  // Pins that a page's place isn't lost as it goes: a scroll reported by then says it is at the top.
  it("reports nothing once the page has gone", async () => {
    vi.useFakeTimers();
    try {
      const onScrollPosition = vi.fn<(position: object) => void>();
      const { unmount } = renderPage(
        <PageScroll onScrollPosition={onScrollPosition}>
          <p>the page</p>
        </PageScroll>,
      );
      fireEvent.scroll(scrollingElement(), { target: { scrollTop: 120 } });
      const reported = onScrollPosition.mock.calls.length;

      unmount();
      await vi.advanceTimersByTimeAsync(1000);

      expect(onScrollPosition).toHaveBeenCalledTimes(reported);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports how far the page has scrolled", () => {
    const onScrollPosition = vi.fn<(position: object) => void>();
    renderPage(
      <PageScroll onScrollPosition={onScrollPosition}>
        <p>the page</p>
      </PageScroll>,
    );

    fireEvent.scroll(scrollingElement(), { target: { scrollTop: 120 } });

    expect(onScrollPosition).toHaveBeenLastCalledWith(expect.objectContaining({ y: 120 }));
  });
});

function PageThatChanges() {
  const [text, setText] = useState("unchanged");

  return (
    <PageScroll startAt={340}>
      <button
        onClick={() => {
          setText("changed");
        }}
      >
        {text}
      </button>
    </PageScroll>
  );
}
