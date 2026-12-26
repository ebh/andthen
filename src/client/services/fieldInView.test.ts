import { describe, expect, it, vi } from "vitest";

import { createFieldInView, type FieldPlace } from "./fieldInView";
import { createPageScroller } from "./pageScroller";

const BAR = { coveredAbove: 60, animates: true };
const LINE = 32;

function box(top: number, height: number) {
  return { getBoundingClientRect: () => ({ top, height }) };
}

function page(viewportHeight: number, y = 0) {
  const scrollTo = vi.fn<(to: { y: number; animated: boolean }) => void>();
  const scroller = createPageScroller();
  scroller.attach({ scrollTo });
  const inView = createFieldInView(scroller);
  const resize = (height: number, contentHeight = 2000): void => {
    inView.moved(scroller.moved({ viewportHeight: height, contentHeight }), BAR);
  };
  scroller.moved({ y });
  inView.bodyRef(box(-y, 2000));
  resize(viewportHeight);

  return { inView, scroller, scrollTo, resize };
}

describe("createFieldInView", () => {
  // Pins that a field the keyboard would cover is brought above it, with a little room under it.
  it("brings the whole of a field into view, below the bar and above the end", () => {
    const { inView, scrollTo } = page(300);

    inView.fields.focused(() => ({ field: box(400, 100) }));

    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 400 + 100 + 12 - 300, animated: true });
  });

  it("goes back up to a field above the page", () => {
    const { inView, scrollTo } = page(300, 500);

    inView.fields.focused(() => ({ field: box(-200, 100) }));

    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 300 - 60 - 100, animated: true });
  });

  // Pins that what is said under a field shows with it, unless it is too far under the caret.
  it.each<[string, number, number]>([
    ["keeps what is said under the field in view too", 300 + 2 * LINE, 364 + 66 + 12 - 230],
    ["lets go of what is too far under the caret's line", 2000, 364 + 12 - 230],
  ])("%s", (_does, underTop, y) => {
    const { inView, scrollTo } = page(230);

    inView.fields.focused(() => ({
      field: box(300, 2 * LINE),
      caret: { text: box(300, 2 * LINE), lineHeight: LINE },
      under: box(underTop, 66),
    }));

    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ y, animated: true });
  });

  // Pins that a writer who goes back to an early line of a long opening keeps that line in view, and is
  // not sent to the end of the field.
  it.each<[string, number, number | null]>([
    ["leaves a line that shows", 2 * LINE, null],
    ["follows the caret down to a line that does not", 10 * LINE, 100 + 10 * LINE + 12 - 300],
    ["goes no further than the field's own end", 40 * LINE, 100 + 20 * LINE + 12 - 300],
  ])("%s", (_does, caretBottom, y) => {
    const { inView, scrollTo } = page(300);
    const place: FieldPlace = {
      field: box(100, 20 * LINE),
      caret: { text: box(100, caretBottom), lineHeight: LINE },
    };

    inView.fields.focused(() => place);

    expect(scrollTo.mock.calls).toEqual(y === null ? [] : [[{ y, animated: true }]]);
  });

  // Pins that a tablet's browser, whose keyboard takes half the page, shows the button with the line
  // being written, and that the line comes first where there is no room for both.
  it.each([
    ["shows the action too where both fit", 150, 130 + LINE + 150 + 12 - 300],
    ["leaves out an action too far down", 250, null],
  ])("%s", (_does, downToActionEnd, y) => {
    const { inView, scrollTo } = page(300);
    inView.actionRef(box(130 + LINE + downToActionEnd - 48, 48));

    inView.fields.focused(() => ({ field: box(130, LINE) }));

    expect(scrollTo.mock.calls).toEqual(y === null ? [] : [[{ y, animated: true }]]);
  });

  // Pins that a dock that grows cannot cover the field where the page never reports its new height.
  it("reads the height the page has now, which its last report may not say", () => {
    const { inView, scroller, scrollTo } = page(300);
    let height = 300;
    scroller.attach({ scrollTo, getBoundingClientRect: () => ({ top: 0, height }) });
    inView.fields.focused(() => ({ field: box(150, 100) }));
    expect(scrollTo).not.toHaveBeenCalled();

    height = 200;
    inView.fields.changed();

    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 150 + 100 + 12 - 200, animated: true });
  });

  it("follows a caret that moves out of sight", () => {
    const { inView, scrollTo } = page(300);
    let caretBottom = LINE;
    inView.fields.focused(() => ({
      field: box(100, 20 * LINE),
      caret: { text: box(100, caretBottom), lineHeight: LINE },
    }));
    expect(scrollTo).not.toHaveBeenCalled();

    caretBottom = 10 * LINE;
    inView.fields.changed();

    expect(scrollTo).toHaveBeenCalledOnce();
  });

  // Pins that the opening keyboard brings the field up, while a reader who scrolls away is let go.
  it("follows a page that changes size, and not one that is scrolled", () => {
    const { inView, scroller, scrollTo, resize } = page(600);
    inView.fields.focused(() => ({ field: box(400, 100) }));
    expect(scrollTo).not.toHaveBeenCalled();

    inView.moved(scroller.moved({ y: 1000 }), BAR);
    expect(scrollTo).not.toHaveBeenCalled();
    scroller.moved({ y: 0 });

    resize(300);
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 212, animated: true });
    resize(300, 2100);
    expect(scrollTo).toHaveBeenCalledOnce();
  });

  it("moves nothing before the page has a size, for a field that has gone, or once focus has left", () => {
    const early = page(0);
    early.inView.fields.focused(() => ({ field: box(400, 100) }));

    const { inView, scrollTo, resize } = page(600);
    inView.fields.changed();
    inView.fields.focused(() => ({ field: null }));
    inView.fields.focused(() => ({ field: box(400, 100) }));
    inView.fields.blurred();
    resize(300);

    expect(early.scrollTo).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
