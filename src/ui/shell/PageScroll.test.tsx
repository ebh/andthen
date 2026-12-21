import { fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PageScroll } from "./PageScroll";
import { renderPage } from "../testing/testRender";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);

describe("PageScroll", () => {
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
