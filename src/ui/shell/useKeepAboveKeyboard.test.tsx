import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStore } from "../../client/services/store";
import { PageScrollContext } from "./PageScrollContext";
import { useKeepAboveKeyboard } from "./useKeepAboveKeyboard";

const PAGE_BOTTOM = 500;
const BAR_HEIGHT = 170;
const SCROLLED = 1000;
const DRAFT = Array.from({ length: 10 }, () => "x".repeat(20)).join("\n");

const noReport = (): void => undefined;
const resizing = { report: noReport, observed: 0 };

class FakeResizeObserver {
  readonly #callback: (entries: { target: Element }[]) => void;

  constructor(callback: (entries: { target: Element }[]) => void) {
    this.#callback = callback;
  }

  observe(target: Element): void {
    resizing.observed += 1;
    resizing.report = () => {
      this.#callback([{ target }]);
    };
  }

  disconnect(): void {
    resizing.observed -= 1;
    resizing.report = noReport;
  }
}

/** The layout event of a target that is now `height` tall. */
function layout(height: number) {
  return { nativeEvent: { layout: { height } } };
}

/** A page whose bottom edge is at 500, a target that ends at `targetEnd`, and the field in it. */
function setUp({
  targetEnd,
  pageIsElement = true,
}: {
  targetEnd: number;
  pageIsElement?: boolean;
}) {
  const page = document.createElement("div");
  const target = document.createElement("div");
  const field = document.createElement("textarea");
  field.value = DRAFT;
  field.style.fontSize = "20px";
  field.style.lineHeight = "32px";
  target.append(field);
  document.body.append(page, target);
  field.focus();
  field.setSelectionRange(DRAFT.length, DRAFT.length);

  page.scrollTop = SCROLLED;
  let height = PAGE_BOTTOM;
  let width = 300;
  Object.defineProperty(page, "clientHeight", { get: () => height });
  Object.defineProperty(page, "clientWidth", { get: () => width });
  vi.spyOn(page, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, 300, height));
  let scrolledUp = 0;
  vi.spyOn(target, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, scrolledUp, 300, targetEnd),
  );
  vi.spyOn(field, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, scrolledUp + 10, 300, targetEnd - 10),
  );

  const bar = createStore(BAR_HEIGHT);
  const targetRef: { current: HTMLElement | null } = { current: target };
  const { result } = renderHook(() => useKeepAboveKeyboard(targetRef, bar), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <PageScrollContext value={{ current: pageIsElement ? page : {} }}>
        {children}
      </PageScrollContext>
    ),
  });

  return {
    ...result.current,
    field,
    scrolledBy: () => page.scrollTop - SCROLLED,
    bar,
    /** Moves the target down the screen, as scrolling up to reread does. */
    scrollUp: (distance: number) => {
      scrolledUp = distance;
    },
    resizePage: (next: number) => {
      height = next;
      resizing.report();
    },
    turnPhone: (nextWidth: number) => {
      width = nextWidth;
      resizing.report();
    },
    unmountTarget: () => {
      targetRef.current = null;
    },
  };
}

describe("useKeepAboveKeyboard in a browser", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resizing.observed = 0;
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  // Pins the case this exists for: the browser stops with the caret at the page's edge, which is
  // under the floating bar.
  it("scrolls the target clear of the bar when the keyboard makes the page shorter", () => {
    const { onFocus, scrolledBy, resizePage } = setUp({ targetEnd: 200 });
    onFocus();

    resizePage(300);

    expect(scrolledBy()).toBe(200 - (300 - BAR_HEIGHT));
  });

  // Pins that a writer who taps early in a long draft still sees where they tapped.
  it("does not scroll while the caret is in a line that shows", () => {
    const { onFocus, field, scrolledBy, resizePage } = setUp({ targetEnd: 400 });
    field.setSelectionRange(0, 0);
    onFocus();

    resizePage(300);

    expect(scrolledBy()).toBe(0);
  });

  it("does not scroll a target that is already clear of the bar", () => {
    const { onFocus, scrolledBy, resizePage } = setUp({ targetEnd: 130 });
    onFocus();

    resizePage(300);

    expect(scrolledBy()).toBe(0);
  });

  // Pins that focus alone moves nothing while the caret shows, even with the end of the target behind the
  // bar: the observer reports the page's size as it starts, and Safari's toolbar covers a little of it.
  it("does not scroll when a field whose caret shows takes focus", () => {
    openKeyboard(PAGE_BOTTOM - 90);
    const { onFocus, field, scrolledBy } = setUp({ targetEnd: 480 });
    const onLineFour = Math.floor(DRAFT.length * 0.35);
    field.setSelectionRange(onLineFour, onLineFour);
    onFocus();

    resizing.report();
    vi.runAllTimers();

    expect(scrolledBy()).toBe(0);
  });

  // Pins the way from the name field to the opening passage: the keyboard is up already, so no change of
  // size is on its way, and "Start the story" would stay behind it.
  it("scrolls once the field takes focus when the keyboard is already open", () => {
    openKeyboard(300);
    const { onFocus, scrolledBy } = setUp({ targetEnd: 350 });

    onFocus();
    expect(scrolledBy()).toBe(0);
    vi.runAllTimers();

    expect(scrolledBy()).toBe(20);
  });

  // Pins that a field reached with the Tab key does not leave its caret under the bar, where the browser
  // thinks that it shows.
  it("scrolls when the field takes focus with its caret under the bar", () => {
    const { onFocus, scrolledBy } = setUp({ targetEnd: 480 });

    onFocus();
    vi.runAllTimers();

    expect(scrolledBy()).toBe(150);
  });

  // Pins that a caret behind the bar counts as out of sight: the writer had already scrolled it away.
  it("leaves a caret that was behind the bar when the bar changes", () => {
    const { onFocus, scrolledBy, bar } = setUp({ targetEnd: 400 });
    onFocus();
    vi.runAllTimers();
    const before = scrolledBy();

    act(() => {
      bar.update(() => BAR_HEIGHT + 30);
    });

    expect(scrolledBy()).toBe(before);
  });

  it("does not scroll for a focus that is lost at once", () => {
    const { onFocus, onBlur, scrolledBy } = setUp({ targetEnd: 480 });

    onFocus();
    onBlur();
    vi.runAllTimers();

    expect(scrolledBy()).toBe(0);
  });

  // Pins that a writer who has scrolled up to reread is not pulled back by a change they did not make,
  // such as "Your turn passed" in the bar, or the notice of a new version under the page.
  it("leaves a writer who is rereading where they are when the bar or the page changes", () => {
    const { onFocus, scrolledBy, scrollUp, resizePage, bar } = setUp({ targetEnd: 300 });
    onFocus();
    vi.runAllTimers();
    scrollUp(600);

    act(() => {
      bar.update(() => BAR_HEIGHT + 30);
    });
    resizePage(440);
    act(() => {
      bar.update(() => BAR_HEIGHT);
    });

    expect(scrolledBy()).toBe(0);
  });

  it("scrolls when the bar grows", () => {
    const { onFocus, scrolledBy, bar } = setUp({ targetEnd: PAGE_BOTTOM - BAR_HEIGHT });
    onFocus();

    act(() => {
      bar.update(() => BAR_HEIGHT + 30);
    });

    expect(scrolledBy()).toBe(30);
  });

  it("follows a field that grows as the writer adds to the end", () => {
    const { onFocus, onTargetLayout, scrolledBy } = setUp({ targetEnd: 350 });
    onFocus();

    onTargetLayout(layout(340), DRAFT);

    expect(scrolledBy()).toBe(20);
  });

  // Pins the growth that decides "showed before": a field that grows by a line pushes the caret, which
  // was in sight, to just under the bar's edge.
  it("follows a caret that the growth itself has pushed out of sight", () => {
    const { onFocus, onTargetLayout, scrolledBy, scrollUp } = setUp({ targetEnd: 410 });
    onFocus();
    onTargetLayout(layout(370), DRAFT);
    const before = scrolledBy();
    // The last line, 40 tall, now starts at the bar's top edge.
    scrollUp(-40);

    onTargetLayout(layout(410), DRAFT);

    expect(scrolledBy() - before).toBe(40);
  });

  // Pins that turning the phone brings the caret back. The story above wraps anew and pushes the field
  // off the screen, so whether the caret showed cannot be judged by where it is now.
  it("scrolls to the caret when the page changes width", () => {
    const { onFocus, scrolledBy, turnPhone } = setUp({ targetEnd: 900 });
    onFocus();

    turnPhone(700);

    expect(scrolledBy()).toBe(900 - (PAGE_BOTTOM - BAR_HEIGHT));
  });

  // Pins that a field which unmounts with the focus, and so gets no blur event, stops listening.
  it("stops listening once the field has gone", () => {
    const { onFocus, scrolledBy, resizePage, unmountTarget } = setUp({ targetEnd: 200 });
    onFocus();
    unmountTarget();

    resizePage(300);

    expect(scrolledBy()).toBe(0);
    expect(resizing.observed).toBe(0);
  });

  // Pins that growth a slow phone reports late, once the writer has scrolled up to reread, does not
  // pull them back to the caret.
  it("leaves a writer who is rereading where they are when the target's growth arrives late", () => {
    const { onFocus, onTargetLayout, scrolledBy, scrollUp } = setUp({ targetEnd: 300 });
    onFocus();
    onTargetLayout(layout(300), DRAFT);

    scrollUp(400);
    onTargetLayout(layout(332), DRAFT);

    expect(scrolledBy()).toBe(0);
  });

  // Pins that a writer who scrolls up to reread stays there: the browser reports a layout for a target
  // that has only moved, and scrolling for it would snap the page back.
  it("stays put when the target moves without growing", () => {
    const { onFocus, onTargetLayout, scrolledBy } = setUp({ targetEnd: 350 });
    onTargetLayout(layout(340), DRAFT);
    onFocus();

    onTargetLayout(layout(340), DRAFT);
    onTargetLayout(layout(300), DRAFT);

    expect(scrolledBy()).toBe(0);
  });

  // Pins that the writer sees what they type after scrolling up to reread: the browser takes a caret
  // under the bar for one that shows.
  it("scrolls back to the caret when the writer types", () => {
    const { onFocus, onType, scrolledBy } = setUp({ targetEnd: 350 });
    onFocus();

    onType(DRAFT);

    expect(scrolledBy()).toBe(20);
  });

  // Pins that a writer who has gone back to the first line can still see it as the text wraps.
  it("stays put while the writer changes an earlier line", () => {
    const { onFocus, onTargetLayout, field, scrolledBy } = setUp({ targetEnd: 350 });
    onFocus();
    field.setSelectionRange(10, 10);

    onTargetLayout(layout(340), DRAFT);

    expect(scrolledBy()).toBe(0);
  });

  it("does nothing before focus, or after the field loses it", () => {
    const { onFocus, onBlur, onTargetLayout, scrolledBy, bar } = setUp({ targetEnd: 480 });

    onTargetLayout(layout(340), DRAFT);
    onFocus();
    onBlur();
    onTargetLayout(layout(400), DRAFT);
    bar.update(() => 300);

    expect(scrolledBy()).toBe(0);
    expect(resizing.observed).toBe(0);
  });

  it("follows once however often the field takes focus", () => {
    const { onFocus } = setUp({ targetEnd: 480 });

    onFocus();
    onFocus();

    expect(resizing.observed).toBe(1);
  });

  it("does nothing on a page that is not an element", () => {
    const { onFocus } = setUp({ targetEnd: 480, pageIsElement: false });

    onFocus();

    expect(resizing.observed).toBe(0);
  });
});

/** `height` is what a phone's keyboard leaves of a page that is 500 tall. */
function openKeyboard(height: number): void {
  vi.stubGlobal("visualViewport", { height, scale: 1 });
  vi.spyOn(document.body, "clientHeight", "get").mockReturnValue(PAGE_BOTTOM);
}
