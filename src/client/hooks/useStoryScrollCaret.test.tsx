import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { storyLayout } from "../logic/storyLayout";
import { createTextPlaces } from "../platform/platformTextPlaces.native";
import { useStoryScroll } from "./useStoryScroll";

vi.mock("tamagui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("tamagui")>()),
  isWeb: false,
}));

vi.mock("../services/reduceMotion", () => ({
  reduceMotion: { getSnapshot: () => false, subscribe: () => () => undefined },
}));

const VIEWPORT = 800;
const TOP_ROOM = 100;
const BAR = 70;
const KEYBOARD = 330;
const LINE = 32;
const CARET_ROOM = 14;
const FIELD_TOP = 1000;
const TALL = LINE * 20;
const SHORT = LINE * 5;
const SETTLED_MS = 60;
const FOOT = 60;

/** Where the end of the draft shows just above what covers the foot of the screen. */
const restingAt = (fieldHeight: number, covered = BAR) =>
  FIELD_TOP + fieldHeight + CARET_ROOM + covered - VIEWPORT;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("tapping a line of a draft taller than the space above the keyboard", () => {
  // Pins the order iOS reports in: the keyboard may come before the focus that opened it. The page
  // then took the draft for one nobody was typing in, and showed its end.
  it.each(["the keyboard", "the focus"])(
    "leaves a clear line alone when %s comes first",
    (first) => {
      const page = setUp({ fieldHeight: TALL, y: restingAt(TALL) });
      page.tap(5, first === "the keyboard");

      expect(page.lineOnScreen(5)).toEqual({ moved: 0, clear: true });
    },
  );

  it("brings a line the keyboard covers just clear of the bar", () => {
    const page = setUp({ fieldHeight: TALL, y: restingAt(TALL) });
    page.tap(14, true);

    expect(page.y()).toBe(FIELD_TOP + 14 * LINE + CARET_ROOM + BAR + KEYBOARD - VIEWPORT);
    expect(page.lineOnScreen(14).clear).toBe(true);
  });

  // Pins that a line is judged by where the page is going, not by where it is on the way there.
  it("brings the line back when it would be hidden by a scroll still under way", () => {
    const page = setUp({ fieldHeight: TALL, y: restingAt(TALL) });
    page.change({ coveredBelow: BAR + KEYBOARD, keyboardUp: true });
    page.focus(5);
    act(() => {
      page.hook().scroller.scrollTo(FIELD_TOP + TALL, true);
      page.hook().followCaret(0);
      vi.advanceTimersByTime(0);
    });
    page.arrive();

    expect(page.lineOnScreen(5).clear).toBe(true);
  });
});

// Pins that a store app does not come back a second time. Only a browser scrolls away by itself after
// a letter; here it would undo a scroll the page was asked for since.
it("goes back to a letter just typed only once", () => {
  const page = setUp({ fieldHeight: TALL, y: restingAt(TALL) });
  page.tap(5, false);
  act(() => {
    page.hook().followCaret(0);
    vi.advanceTimersByTime(0);
    page.hook().scroller.scrollTo(0, true);
  });
  page.arrive();

  page.settle();

  expect(page.y()).toBe(0);
});

describe("tapping a line that is already clear", () => {
  it("does not bring up the rest of a draft that would fit above the keyboard", () => {
    const page = setUp({ fieldHeight: SHORT, y: FIELD_TOP - 250 });
    page.tap(1, false);

    expect(page.lineOnScreen(1)).toEqual({ moved: 0, clear: true });
  });

  // Pins that a browser, which tells of a changed size late, is not scrolled to the caret's old line.
  it("goes by the caret's line as it is, not as it was last reported", () => {
    const page = setUp({ fieldHeight: TALL, y: FIELD_TOP + 300 });
    page.reportCaret(1);
    page.hook().caretRef(element(0, 15 * LINE));

    page.focusField();
    page.settle();

    expect(page.lineOnScreen(15)).toEqual({ moved: 0, clear: true });
  });
});

describe("a bar that grows, as when an add fails or the turn runs out", () => {
  it("keeps the end of the draft above it when the caret is there", () => {
    const page = setUp({ fieldHeight: TALL, y: restingAt(TALL) });
    page.tap(20, false);
    page.settle();

    page.change({ coveredBelow: BAR + 54 + KEYBOARD });

    expect(page.y()).toBe(restingAt(TALL, BAR + 54 + KEYBOARD));
  });

  it("keeps the end of a draft nobody is typing in above it", () => {
    const page = setUp({ fieldHeight: SHORT, y: restingAt(SHORT) });

    page.change({ coveredBelow: BAR + 54 });

    expect(page.y()).toBe(restingAt(SHORT, BAR + 54));
  });

  it("brings the lines below the caret with it when they fit", () => {
    const page = setUp({ fieldHeight: SHORT, y: restingAt(SHORT) });
    page.tap(1, false);
    page.settle();

    page.change({ coveredBelow: BAR + 54 + KEYBOARD });

    expect(page.y()).toBe(restingAt(SHORT, BAR + 54 + KEYBOARD));
    expect(page.lineOnScreen(1).clear).toBe(true);
  });

  it("does not move a clear line of a draft too tall to show whole", () => {
    const page = setUp({ fieldHeight: TALL, y: restingAt(TALL) });
    page.tap(5, false);
    page.settle();
    const before = page.y();

    page.change({ coveredBelow: BAR + 54 + KEYBOARD });

    expect(page.y()).toBe(before);
  });
});

describe("rereading with the field still focused", () => {
  // Pins that a writer who has scrolled up to reread is not pulled back by a change they did not make,
  // such as "Your turn passed" in the bar, or a taller keyboard.
  it("leaves the writer where they are when the bar or the keyboard changes", () => {
    const page = rereading();

    page.change({ coveredBelow: BAR + 54 + KEYBOARD });
    page.change({ coveredBelow: BAR + KEYBOARD });
    page.change({ coveredBelow: BAR + KEYBOARD + 50 });

    expect(page.y()).toBe(100);
  });

  // Pins that a new line which a slow phone reports late, once the writer has scrolled up to reread,
  // does not pull them back to it.
  it("leaves the writer where they are when the growth of their draft is reported late", () => {
    const page = rereading();

    page.grow(TALL + LINE);
    page.reportCaret(21);
    page.settle();

    expect(page.y()).toBe(100);
  });

  // Pins what a send does to a writer who has looked away from their draft: one that fails puts an
  // error in the bar, and one that works puts the passage in the story and takes the field away.
  it("leaves the writer where they are when their passage fails to send or is added", () => {
    const page = rereading();

    page.change({ coveredBelow: BAR + 54 + KEYBOARD });
    expect(page.y()).toBe(100);

    page.passageAdded();
    expect(page.y()).toBe(100);
  });

  it("goes back to the caret when the writer types", () => {
    const page = rereading();

    act(() => {
      page.hook().followCaret(0);
    });
    page.settle();

    expect(page.lineOnScreen(20).clear).toBe(true);
  });

  it("goes to the line of a caret that the writer moves with the keys", () => {
    const page = rereading();

    page.reportCaret(19);
    page.settle();

    expect(page.lineOnScreen(19).clear).toBe(true);
  });
});

describe("leaving a draft taller than the screen", () => {
  const LINES = 40;
  const draft = { fieldHeight: LINES * LINE };
  const withoutKeyboard = { coveredBelow: BAR, keyboardUp: false };

  // Pins that the page stays where the writer left it. The bar and the keyboard that go with the
  // focus changed the page's size, and it scrolled to the draft's end.
  it("stays at the line the writer left", () => {
    const page = setUp({ ...draft, y: FIELD_TOP });
    page.tap(8, false);

    page.leave();
    page.change(withoutKeyboard);

    expect(page.lineOnScreen(8)).toEqual({ moved: 0, clear: true });
  });

  it("still shows the end of the draft to a writer who left it there", () => {
    const page = setUp({ ...draft, y: restingAt(draft.fieldHeight) });
    page.tap(LINES, false);

    page.leave();
    page.change({ ...withoutKeyboard, coveredBelow: BAR + KEYBOARD + 54 });

    expect(page.y()).toBe(restingAt(draft.fieldHeight, BAR + KEYBOARD + 54));
  });

  // Pins that a reader who scrolls back to the story is not pulled to the draft again, even if they
  // take hold of the page while it is still on its way to the draft's end.
  it("lets the reader scroll away from a page that is still moving", () => {
    const page = setUp({ ...draft, y: restingAt(draft.fieldHeight) });
    page.resize({ coveredBelow: BAR + 54 });
    page.scrollTo(FIELD_TOP - 400);

    page.change({ coveredBelow: BAR });

    expect(page.y()).toBe(FIELD_TOP - 400);
  });
});

describe("a phone on its side, with little room above its keyboard", () => {
  // Pins that the bars never leave the writer typing a line they cannot see: the page bar goes, and
  // the line takes its place.
  it("puts the page bar away for the line being typed, until the writer leaves the field", () => {
    const page = setUp({ fieldHeight: TALL, y: restingAt(TALL) });
    page.focus(20);
    page.change(roomFor(2 * LINE));
    expect(page.hook().barHidden).toBe(false);

    page.change(roomFor(2 * LINE - 1));
    page.settle();
    expect(page.hook().barHidden).toBe(true);
    page.change(roomFor(-TOP_ROOM + LINE + CARET_ROOM));
    const lineTop = FIELD_TOP + 19 * LINE - page.y();
    expect(lineTop).toBe(0);

    page.leave();
    expect(page.hook().barHidden).toBe(false);
  });

  it("keeps the page bar while the tools are in the page, clear of the keyboard", () => {
    const page = setUp({ fieldHeight: SHORT, y: restingAt(SHORT) });
    page.focus(5);
    act(() => {
      page.hook().showBar();
    });

    page.change({ ...roomFor(0), toolsInPage: true });

    expect(page.hook().barHidden).toBe(false);
  });
});

describe("a writer at their draft", () => {
  it("sees the end of the story once their passage is added", () => {
    const page = setUp({ fieldHeight: TALL, y: restingAt(TALL) });
    page.tap(20, false);

    page.passageAdded();

    expect(page.isAtEnd()).toBe(true);
  });

  // Pins that the page goes by the caret as it is once the text has gone. The last line reported is
  // where the caret was, far below the draft that is left.
  it("sees the line that is left after deleting most of a long draft", () => {
    const page = setUp({ fieldHeight: TALL, y: restingAt(TALL) });
    page.tap(20, false);

    page.grow(3 * LINE);
    page.hook().caretRef(element(0, 3 * LINE));
    act(() => {
      page.hook().followCaret(0);
      vi.advanceTimersByTime(0);
    });
    page.arrive();
    expect(page.lineOnScreen(3).clear).toBe(true);

    page.reportCaret(3);
    page.settle();
    expect(page.lineOnScreen(3).clear).toBe(true);
  });

  // Pins iOS after a deletion from the middle, where it reports the caret second: the text is laid out
  // up to the old place of the caret first.
  it("sees the caret's line when it is reported after the text has gone", () => {
    const page = setUp({ fieldHeight: TALL, y: restingAt(TALL) });
    page.tap(20, false);

    page.grow(16 * LINE);
    page.hook().caretRef(element(0, 16 * LINE));
    act(() => {
      page.hook().followCaret(0);
      vi.advanceTimersByTime(0);
    });
    page.arrive();
    page.hook().caretRef(element(0, 2 * LINE));
    page.reportCaret(2);
    page.settle();

    expect(page.lineOnScreen(2).clear).toBe(true);
  });

  // Pins that turning the phone, which wraps the story anew and moves the field, keeps the caret's
  // line in view.
  it("sees the caret's line after the story above it is wrapped anew", () => {
    const page = setUp({ fieldHeight: TALL, y: restingAt(TALL) });
    page.tap(20, false);

    page.moveField(-400);

    expect(page.lineOnScreen(20).clear).toBe(true);
  });
});

/** A keyboard that leaves this much between the page bar and the writing bar. */
function roomFor(height: number) {
  return { coveredBelow: VIEWPORT - TOP_ROOM - height, keyboardUp: true };
}

function element(top: number, height: number) {
  return { getBoundingClientRect: () => ({ top, height }) };
}

/** A writer at the end of a tall draft who has scrolled up, with the field still focused. */
function rereading() {
  const page = setUp({ fieldHeight: TALL, y: restingAt(TALL) });
  page.tap(20, false);
  page.scrollTo(100);

  return page;
}

function setUp({ fieldHeight, y }: { fieldHeight: number; y: number }) {
  let where = y;
  let goingTo = y;
  let fieldTop = FIELD_TOP;
  let height = fieldHeight;
  const contentHeight = (covered: number) => fieldTop + height + FOOT + covered;
  const facts = {
    layout: storyLayout({ isWeb: false, width: 390, height: 844, textScale: 1 }),
    places: createTextPlaces(),
    opening: { type: "start" as const },
    topRoom: TOP_ROOM,
    topInset: 0,
    coveredBelow: BAR,
    keyboardUp: false,
    fieldFocused: false,
    toolsInPage: false,
    draftIsEmpty: false,
    passageCount: 3,
    followsEnd: false,
    justAdded: false,
    keepsBar: false,
  };
  const { result, rerender } = renderHook((now: typeof facts) => useStoryScroll(now), {
    initialProps: facts,
  });
  let now = facts;
  const report = (change: { y?: number; viewportHeight?: number; contentHeight?: number }) => {
    act(() => {
      result.current.moved(result.current.scroller.moved(change));
    });
  };
  const arrive = () => {
    if (goingTo !== where) {
      where = goingTo;
      report({ y: where });
    }
  };
  const change = (next: Partial<typeof facts>) => {
    now = { ...now, ...next };
    rerender(now);
    report({ contentHeight: contentHeight(now.coveredBelow) });
  };
  const reportCaret = (line: number) => {
    act(() => {
      result.current.caretLineAt(line * LINE);
    });
  };
  const focusField = () => {
    act(() => {
      result.current.followCaret(SETTLED_MS);
    });
    now = { ...now, fieldFocused: true };
    rerender(now);
  };
  const scrollTo = (place: number) => {
    act(() => {
      result.current.scroller.grabbed();
    });
    where = place;
    goingTo = place;
    report({ y: place });
  };
  const focus = (line: number) => {
    focusField();
    reportCaret(line);
  };
  const settle = () => {
    act(() => {
      vi.advanceTimersByTime(SETTLED_MS);
    });
    arrive();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    arrive();
  };

  act(() => {
    result.current.bodyRef(element(0, 0));
    result.current.fieldRef(element(FIELD_TOP - TOP_ROOM, fieldHeight));
    result.current.scroller.attach({
      scrollTo: (to: { y: number }) => {
        goingTo = Math.min(to.y, contentHeight(now.coveredBelow) - VIEWPORT);
      },
    });
  });
  report({ viewportHeight: VIEWPORT, contentHeight: contentHeight(BAR) });
  act(() => {
    result.current.scroller.grabbed();
  });
  report({ y });
  goingTo = y;

  return {
    hook: () => result.current,
    y: () => where,
    arrive,
    change: (next: Partial<typeof facts>) => {
      change(next);
      arrive();
    },
    /** What `change` does, seen before the scroll it asks for has moved the page. */
    resize: change,
    focus,
    focusField,
    leave: () => {
      act(() => {
        result.current.leaveCaret();
      });
      now = { ...now, fieldFocused: false };
      rerender(now);
    },
    reportCaret,
    /** The field takes its new height before the page is told where the caret's line is. */
    grow: (next: number) => {
      height = next;
      result.current.fieldRef(element(fieldTop - TOP_ROOM, height));
    },
    moveField: (by: number) => {
      fieldTop += by;
      result.current.fieldRef(element(fieldTop - TOP_ROOM, height));
      change({});
      arrive();
    },
    /** The passage takes the field's place in the page. */
    passageAdded: () => {
      act(() => {
        result.current.fieldRef(null);
      });
      fieldTop += 2;
      change({
        fieldFocused: false,
        draftIsEmpty: true,
        passageCount: now.passageCount + 1,
        followsEnd: true,
        justAdded: true,
      });
      arrive();
    },
    isAtEnd: () => where === contentHeight(now.coveredBelow) - VIEWPORT,
    scrollTo,
    settle,
    tap: (line: number, keyboardFirst: boolean) => {
      const keyboard = { coveredBelow: BAR + KEYBOARD, keyboardUp: true };
      if (keyboardFirst) {
        change(keyboard);
        focus(line);
      } else {
        focus(line);
        change(keyboard);
      }
      settle();
    },
    lineOnScreen: (line: number) => {
      const bottom = fieldTop + line * LINE - where;

      return {
        moved: where - y,
        clear: bottom - LINE >= TOP_ROOM && bottom <= VIEWPORT - now.coveredBelow,
      };
    },
  };
}
