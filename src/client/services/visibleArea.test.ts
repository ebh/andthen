import { describe, expect, it, vi } from "vitest";

import { createVisibleArea } from "./visibleArea";

const PAGE_HEIGHT = 589;

function setUp() {
  const viewport = Object.assign(new EventTarget(), {
    offsetTop: 0,
    height: PAGE_HEIGHT,
    scale: 1,
  });
  const page = { scrolled: false, focused: "name" };
  const resetPageScroll = vi.fn<() => void>(() => {
    page.scrolled = false;
  });
  const showFocusedField = vi.fn<() => void>();
  const area = createVisibleArea({
    viewport,
    pageHeight: () => PAGE_HEIGHT,
    isPageScrolled: () => page.scrolled,
    focusedField: () => page.focused,
    resetPageScroll,
    showFocusedField,
  });

  return {
    area,
    page,
    resetPageScroll,
    showFocusedField,
    change: (event: "resize" | "scroll", next: Partial<typeof viewport>) => {
      Object.assign(viewport, next);
      viewport.dispatchEvent(new Event(event));
    },
  };
}

describe("createVisibleArea", () => {
  it("is null while the whole page shows", () => {
    const { area } = setUp();
    area.subscribe(() => undefined);

    expect(area.getSnapshot()).toBeNull();
  });

  // Pins the first read: Safari's toolbar covers the end of the page before anything has changed.
  it("reads what shows as soon as someone follows it", () => {
    const { area, change } = setUp();
    change("resize", { height: 549 });

    area.subscribe(() => undefined);

    expect(area.getSnapshot()).toEqual({ top: 0, height: 549 });
  });

  it("follows a keyboard that opens, moves the page and closes", () => {
    const { area, change } = setUp();
    area.subscribe(() => undefined);

    change("resize", { height: 287 });
    expect(area.getSnapshot()).toEqual({ top: 0, height: 287 });

    change("scroll", { offsetTop: 40 });
    expect(area.getSnapshot()).toEqual({ top: 40, height: 287 });

    change("resize", { offsetTop: 0, height: PAGE_HEIGHT });
    expect(area.getSnapshot()).toBeNull();
  });

  // Pins that Safari's own scroll of the whole page is undone: left alone, the page stays blank
  // after the keyboard closes.
  it("puts the whole page back at the top on each change", () => {
    const { area, change, resetPageScroll } = setUp();
    area.subscribe(() => undefined);
    resetPageScroll.mockClear();

    change("resize", { height: 287 });

    expect(resetPageScroll).toHaveBeenCalledOnce();
  });

  // Pins that a field the browser had scrolled to is not lost behind the keyboard when the page is put
  // back, both as the keyboard opens and when the writer moves on to the next field.
  it("shows the focused field again after the page has changed or been put back", () => {
    const { area, page, change, showFocusedField } = setUp();
    area.subscribe(() => undefined);
    expect(showFocusedField).not.toHaveBeenCalled();

    change("resize", { height: 287 });
    expect(showFocusedField).toHaveBeenCalledTimes(1);

    page.scrolled = true;
    change("scroll", {});
    expect(showFocusedField).toHaveBeenCalledTimes(2);

    page.focused = "email";
    change("scroll", { offsetTop: 40 });
    expect(showFocusedField).toHaveBeenCalledTimes(3);
  });

  // Pins that a writer who scrolls up to reread is not taken back to the field, nor one who pans the
  // whole page, which Safari reports as a new top.
  it("leaves the field alone when nothing has changed, or the whole page shows", () => {
    const { area, change, showFocusedField } = setUp();
    area.subscribe(() => undefined);
    change("resize", { height: 287 });
    showFocusedField.mockClear();

    change("scroll", {});
    change("scroll", { offsetTop: 40 });
    change("resize", { offsetTop: 0, height: PAGE_HEIGHT });

    expect(showFocusedField).not.toHaveBeenCalled();
  });

  // Pins that a reader can pinch to zoom and pan: a page resized or scrolled back under their
  // fingers could not be read.
  it("leaves a zoomed page alone", () => {
    const { area, page, change, resetPageScroll, showFocusedField } = setUp();
    area.subscribe(() => undefined);
    resetPageScroll.mockClear();

    page.scrolled = true;
    change("resize", { height: PAGE_HEIGHT / 2, scale: 2 });
    change("scroll", { offsetTop: 90 });

    expect(area.getSnapshot()).toBeNull();
    expect(resetPageScroll).not.toHaveBeenCalled();
    expect(showFocusedField).not.toHaveBeenCalled();
  });

  // Pins that a pinch with the keyboard up does not drop the bar behind it. The height a browser reports
  // during a zoom is rounded, so what comes back is a little off.
  it("keeps the page above the keyboard through a zoom", () => {
    const { area, change, showFocusedField } = setUp();
    area.subscribe(() => undefined);
    change("resize", { offsetTop: 10, height: 287 });
    showFocusedField.mockClear();

    change("resize", { offsetTop: 60, height: 142, scale: 2 });

    expect(area.getSnapshot()).toEqual({ top: 10, height: 287 });
    expect(showFocusedField).not.toHaveBeenCalled();
  });

  it("follows a keyboard that opens and closes during a zoom", () => {
    const { area, change, showFocusedField } = setUp();
    area.subscribe(() => undefined);
    change("resize", { height: PAGE_HEIGHT / 2, scale: 2 });

    change("resize", { height: 143.5 });
    expect(area.getSnapshot()).toEqual({ top: 0, height: 287 });

    change("resize", { height: 294 });
    expect(area.getSnapshot()).toBeNull();
    expect(showFocusedField).not.toHaveBeenCalled();
  });

  it("tells its followers only when what shows has changed", () => {
    const { area, change } = setUp();
    const listener = vi.fn<() => void>();
    area.subscribe(listener);
    change("resize", { height: 287 });
    listener.mockClear();

    change("scroll", {});

    expect(listener).not.toHaveBeenCalled();
  });

  it("stops listening once nobody follows it", () => {
    const { area, change } = setUp();
    const stop = area.subscribe(() => undefined);
    stop();

    change("resize", { height: 287 });
    change("scroll", { height: 200 });

    expect(area.getSnapshot()).toBeNull();
  });

  it("stays null in a browser that cannot say what shows", () => {
    const area = createVisibleArea({
      viewport: null,
      pageHeight: () => PAGE_HEIGHT,
      isPageScrolled: () => false,
      focusedField: () => null,
      resetPageScroll: () => undefined,
      showFocusedField: () => undefined,
    });
    area.subscribe(() => undefined);

    expect(area.getSnapshot()).toBeNull();
  });
});
