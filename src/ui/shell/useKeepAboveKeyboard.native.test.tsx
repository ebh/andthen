import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HeaderHeightContext } from "expo-router/react-navigation";

import { createStore } from "../../client/services/store";
import { PageScrollContext } from "./PageScrollContext";
import { useKeepAboveKeyboard } from "./useKeepAboveKeyboard.native";

interface Frame {
  screenX: number;
  screenY: number;
  width: number;
  height: number;
}

type ShownListener = (event: { endCoordinates: Frame }) => void;

const keyboard = vi.hoisted(() => {
  const state: {
    frame: Frame | null;
    listeners: Set<ShownListener>;
    hideListeners: Set<ShownListener>;
    field: unknown;
  } = {
    frame: null,
    listeners: new Set(),
    hideListeners: new Set(),
    field: null,
  };

  return state;
});

const phone = vi.hoisted(() => ({ fontScale: 1 }));

vi.mock("expo-router/react-navigation", async () => {
  const { createContext } = await import("react");

  return { HeaderHeightContext: createContext(0) };
});

vi.mock("tamagui", () => ({ useMedia: () => ({ md: false }) }));

vi.mock("react-native", () => ({
  useWindowDimensions: () => ({ fontScale: phone.fontScale }),
  TextInput: { State: { currentlyFocusedInput: () => keyboard.field } },
  Keyboard: {
    metrics: () => keyboard.frame ?? undefined,
    addListener: (event: string, listener: ShownListener) => {
      const listeners = event === "keyboardDidShow" ? keyboard.listeners : keyboard.hideListeners;
      listeners.add(listener);

      return { remove: () => listeners.delete(listener) };
    },
  },
}));

const PAGE_TOP = 59;
const BAR = 200;
const LETTERS: Frame = { screenX: 0, screenY: 540, width: 400, height: 334 };
const EMOJI: Frame = { ...LETTERS, screenY: 490, height: 384 };
const NO_SIZE: Frame = { screenX: 0, screenY: 0, width: 0, height: 0 };

const TEN_LINES = Array.from({ length: 10 }, () => "x".repeat(20)).join("\n");
const AT_END = TEN_LINES.length;
const ON_LINE_ONE = 5;

/** A field of ten lines, each 40 tall, at the top of a form with a button under the field. */
const FIELD_HEIGHT = 400;
const FORM_HEIGHT = 500;

function framed(height: number, top: () => number) {
  return {
    measureInWindow: (
      callback: (x: number, y: number, width: number, height: number) => void,
    ): void => {
      callback(0, top(), 335, height);
    },
  };
}

function showKeyboard(frame: Frame): void {
  keyboard.frame = frame;
  for (const listener of keyboard.listeners) {
    listener({ endCoordinates: frame });
  }
}

function hideKeyboard(): void {
  keyboard.frame = null;
  for (const listener of keyboard.hideListeners) {
    listener({ endCoordinates: NO_SIZE });
  }
}

/** The layout event of a target that is now `height` tall. */
function layout(height: number) {
  return { nativeEvent: { layout: { height } } };
}

function setUp(page: unknown, clearanceBelow = 0, headerHeight = 0) {
  let formTop = 200;
  const scrollToKeyboard = vi.fn<(node: unknown, offset: number, prevent: boolean) => void>();
  const target: { current: ReturnType<typeof framed> | null } = {
    current: framed(FORM_HEIGHT, () => formTop),
  };
  keyboard.field = framed(FIELD_HEIGHT, () => formTop);
  const clearance = createStore(clearanceBelow);
  const pageRef = {
    current:
      page === "scroller"
        ? {
            ...framed(800, () => PAGE_TOP),
            scrollResponderScrollNativeHandleToKeyboard: scrollToKeyboard,
          }
        : page,
  };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <HeaderHeightContext value={headerHeight}>
      <PageScrollContext value={pageRef}>{children}</PageScrollContext>
    </HeaderHeightContext>
  );
  const { result } = renderHook(() => useKeepAboveKeyboard(target, clearance), { wrapper });

  const { onFocus, onType, onCaretMove } = result.current;
  onType(TEN_LINES);
  onCaretMove(AT_END);

  return {
    ...result.current,
    /** iOS reports the caret just after the focus. */
    focus: (caret: number) => {
      onFocus();
      onCaretMove(caret);
      vi.runAllTimers();
    },
    scrollToKeyboard,
    target,
    /** Scrolls the page until the form ends there. */
    scrollFormEndTo: (bottom: number) => {
      formTop = bottom - FORM_HEIGHT;
    },
    setClearance: (height: number) => {
      clearance.update(() => height);
    },
  };
}

describe("useKeepAboveKeyboard on a phone", () => {
  beforeEach(() => {
    keyboard.frame = null;
    keyboard.listeners.clear();
    keyboard.hideListeners.clear();
    phone.fontScale = 1;
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // Pins that the whole form, not just the focused field, is scrolled above the keyboard, and that
  // the page's own distance from the top of the screen is added, which React Native leaves out.
  // Without it the submit button stays behind the keyboard.
  it("scrolls the form above a keyboard that is already up", () => {
    keyboard.frame = LETTERS;
    const { focus, scrollToKeyboard, target } = setUp("scroller");

    focus(AT_END);

    expect(scrollToKeyboard).toHaveBeenCalledExactlyOnceWith(target.current, PAGE_TOP, true);
  });

  // Pins that what floats above the keyboard under the target is kept clear: without it the
  // story page's floating bar covers the passage field the writer is typing in.
  it("leaves room under the target for what floats above the keyboard", () => {
    keyboard.frame = LETTERS;
    const { focus, scrollToKeyboard, target } = setUp("scroller", 200);

    focus(AT_END);

    expect(scrollToKeyboard).toHaveBeenCalledExactlyOnceWith(target.current, PAGE_TOP + 200, true);
  });

  // Pins that the clearance is read when the scroll runs, not when focus happened: the bar is
  // measured only once it mounts, after the page has scrolled to the field.
  it("uses the clearance as it is when the keyboard has opened", () => {
    const { focus, scrollToKeyboard, target, setClearance } = setUp("scroller", 0);

    focus(AT_END);
    setClearance(200);
    showKeyboard(LETTERS);

    expect(scrollToKeyboard).toHaveBeenCalledExactlyOnceWith(target.current, PAGE_TOP + 200, true);
  });

  // Pins that a bar which grows while the writer types, such as the turn-passed line, scrolls the
  // field up again. Without it the last lines of the draft sit under the bar.
  it("scrolls again when what floats above the keyboard grows while the field has focus", () => {
    keyboard.frame = LETTERS;
    const { focus, scrollFormEndTo, scrollToKeyboard, target, setClearance } = setUp(
      "scroller",
      BAR,
    );
    focus(AT_END);
    scrollFormEndTo(LETTERS.screenY - BAR);
    scrollToKeyboard.mockClear();

    setClearance(240);

    expect(scrollToKeyboard).toHaveBeenCalledExactlyOnceWith(target.current, PAGE_TOP + 240, true);
  });

  // Pins that a field that is not being typed in is left alone when the bar changes size.
  it("does not scroll when the clearance changes without focus", () => {
    keyboard.frame = LETTERS;
    const { scrollToKeyboard, setClearance } = setUp("scroller", 200);

    setClearance(240);

    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins that the scroll waits for the keyboard to finish opening, since the keyboard's height is
  // only known then.
  it("scrolls once the keyboard has opened", () => {
    const { focus, scrollToKeyboard } = setUp("scroller");

    focus(AT_END);
    expect(scrollToKeyboard).not.toHaveBeenCalled();

    showKeyboard(LETTERS);

    expect(scrollToKeyboard).toHaveBeenCalledTimes(1);
  });

  // Pins that a scroll cut short is made again: each time iOS reports the keyboard, React Native may
  // move the page itself, which cancels the scroll under way.
  it("scrolls again when the keyboard reports the same place and the caret is still hidden", () => {
    const { focus, scrollFormEndTo, scrollToKeyboard } = setUp("scroller", BAR);
    focus(AT_END);
    showKeyboard(LETTERS);
    scrollToKeyboard.mockClear();

    // The last line ends on the keyboard's top edge, behind the bar.
    scrollFormEndTo(LETTERS.screenY + FORM_HEIGHT - FIELD_HEIGHT);
    showKeyboard(LETTERS);

    expect(scrollToKeyboard).toHaveBeenCalledTimes(1);
  });

  // Pins that a taller keyboard, or the same one after the phone turns, moves the page again.
  // Without it the last lines of the draft are behind the bar the keyboard has lifted.
  it.each([
    ["changes height", EMOJI],
    ["turns with the phone", { ...LETTERS, width: 800 }],
  ])("scrolls again when the keyboard %s", (_name, frame) => {
    const { focus, scrollFormEndTo, scrollToKeyboard } = setUp("scroller", 100);
    focus(AT_END);
    showKeyboard(LETTERS);
    scrollFormEndTo(LETTERS.screenY - 50);
    scrollToKeyboard.mockClear();

    showKeyboard(frame);

    expect(scrollToKeyboard).toHaveBeenCalledTimes(1);
  });

  // Pins that a writer who has scrolled up to reread, with the field still focused, is not pulled back
  // by a change they did not make, such as "Your turn passed" in the bar.
  it("leaves a writer who is rereading where they are when the bar or the keyboard changes", () => {
    const { focus, scrollFormEndTo, scrollToKeyboard, setClearance } = setUp("scroller", BAR);
    focus(AT_END);
    showKeyboard(LETTERS);
    scrollFormEndTo(1200);
    scrollToKeyboard.mockClear();

    setClearance(240);
    setClearance(BAR);
    showKeyboard(EMOJI);

    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins the way back from the suggestions: the sheet hides the keyboard, the page settles lower, and the
  // same keyboard returns with no new focus.
  it("scrolls again when the same keyboard returns", () => {
    const { focus, scrollFormEndTo, scrollToKeyboard } = setUp("scroller", BAR);
    focus(AT_END);
    showKeyboard(LETTERS);
    scrollToKeyboard.mockClear();

    hideKeyboard();
    scrollFormEndTo(800);
    showKeyboard(LETTERS);

    expect(scrollToKeyboard).toHaveBeenCalledTimes(1);
  });

  it("leaves a writer who is rereading where they are when the same keyboard returns", () => {
    const { focus, scrollFormEndTo, scrollToKeyboard } = setUp("scroller", BAR);
    focus(AT_END);
    showKeyboard(LETTERS);
    scrollFormEndTo(1200);
    scrollToKeyboard.mockClear();

    hideKeyboard();
    showKeyboard(LETTERS);

    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins that the bar a writer cannot see past counts: a caret that was under it had already left.
  it("takes a caret that was behind the bar for one out of sight", () => {
    keyboard.frame = LETTERS;
    const { focus, scrollFormEndTo, scrollToKeyboard, setClearance } = setUp("scroller", BAR);
    focus(AT_END);
    // The last line is from 440 to 480, and the bar starts at 340.
    scrollFormEndTo(580);
    scrollToKeyboard.mockClear();

    setClearance(240);

    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins the finish of React Native's own move: a taller keyboard takes the page to the caret, which
  // lands just above the keyboard and so behind the bar.
  it("brings the caret out from behind the bar when a taller keyboard has moved the page", () => {
    const { focus, scrollFormEndTo, scrollToKeyboard } = setUp("scroller", BAR);
    focus(AT_END);
    showKeyboard(LETTERS);
    // The last line ends at the taller keyboard's top edge.
    scrollFormEndTo(EMOJI.screenY + FORM_HEIGHT - FIELD_HEIGHT);
    scrollToKeyboard.mockClear();

    showKeyboard(EMOJI);

    expect(scrollToKeyboard).toHaveBeenCalledTimes(1);
  });

  // Pins the distance where the caret's line, not the form's end, sets it. Line six of ten runs from 400
  // to 440 and needs a line of 32 under it, so the page moves by 472 - 340 = 132. React Native would put
  // the form's end, at 700, on the keyboard's top edge, at 540, so the offset takes that 160 off.
  it("scrolls no further than the caret's line needs", () => {
    keyboard.frame = LETTERS;
    const { focus, scrollToKeyboard, target } = setUp("scroller", BAR);

    focus(TEN_LINES.split("\n").slice(0, 6).join("\n").length);

    expect(scrollToKeyboard).toHaveBeenCalledExactlyOnceWith(
      target.current,
      PAGE_TOP + 132 - 160,
      true,
    );
  });

  // Pins that the reader's text size counts: at three times the size the line of room under the
  // caret's line is 96 tall, not 32.
  it("judges the caret's line at the reader's text size", () => {
    phone.fontScale = 3;
    keyboard.frame = LETTERS;
    const { focus, scrollToKeyboard, target } = setUp("scroller", BAR);

    focus(TEN_LINES.split("\n").slice(0, 6).join("\n").length);

    expect(scrollToKeyboard).toHaveBeenCalledExactlyOnceWith(
      target.current,
      PAGE_TOP + 196 - 160,
      true,
    );
  });

  // Pins that the header, which the page runs under, does not cover the caret's line. The last line is
  // from 560 to 600, so under a header that ends at 520 there are 40 to spare.
  it("keeps the caret's line below the header", () => {
    keyboard.frame = LETTERS;
    const { focus, scrollToKeyboard, target } = setUp("scroller", BAR, 520);

    focus(AT_END);

    expect(scrollToKeyboard).toHaveBeenCalledExactlyOnceWith(
      target.current,
      PAGE_TOP + 40 - 160,
      true,
    );
  });

  // Pins Undo and a picked suggestion: iOS keeps the caret's distance from the end of a text set by
  // code and reports nothing, so the old position would leave the caret behind the keyboard.
  it("follows the caret to the end of a text that code has put in the field", () => {
    keyboard.frame = LETTERS;
    const { focus, onTargetLayout, onType, onCaretMove, scrollToKeyboard, target } = setUp(
      "scroller",
      BAR,
    );
    focus(AT_END);
    onType("Short");
    onCaretMove("Short".length);
    onTargetLayout(layout(100), "Short");
    scrollToKeyboard.mockClear();

    onTargetLayout(layout(FORM_HEIGHT), TEN_LINES);

    expect(scrollToKeyboard).toHaveBeenCalledExactlyOnceWith(target.current, PAGE_TOP + BAR, true);
  });

  // Pins that a picked suggestion shows even when it is shorter than the draft it replaces.
  it("scrolls to a shorter text that code has put in the field", () => {
    keyboard.frame = LETTERS;
    const { focus, onTargetLayout, scrollToKeyboard } = setUp("scroller", BAR);
    onTargetLayout(layout(FORM_HEIGHT), TEN_LINES);
    focus(AT_END);
    scrollToKeyboard.mockClear();

    onTargetLayout(layout(100), "Short");

    expect(scrollToKeyboard).toHaveBeenCalledTimes(1);
  });

  // Pins that what happens to a passage after "Add to the story" moves nobody who has scrolled up to
  // reread: a send that fails puts an error line under the field, and one that works empties it.
  it("leaves a writer who is rereading where they are when their passage fails to send or is sent", () => {
    keyboard.frame = LETTERS;
    const { focus, onTargetLayout, scrollFormEndTo, scrollToKeyboard } = setUp("scroller", BAR);
    onTargetLayout(layout(FORM_HEIGHT), TEN_LINES);
    focus(AT_END);
    scrollFormEndTo(1200);
    vi.advanceTimersByTime(1000);
    scrollToKeyboard.mockClear();

    onTargetLayout(layout(FORM_HEIGHT + 40), TEN_LINES);
    expect(scrollToKeyboard).not.toHaveBeenCalled();

    onTargetLayout(layout(140), "");
    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins the growth that decides "showed before": a field that grows by a line pushes the caret, which
  // was in sight, to just under the bar's edge.
  it("follows a caret that the growth itself has pushed out of sight", () => {
    keyboard.frame = LETTERS;
    const { focus, onTargetLayout, scrollFormEndTo, scrollToKeyboard } = setUp("scroller");
    onTargetLayout(layout(FORM_HEIGHT - 40), TEN_LINES);
    focus(AT_END);
    vi.advanceTimersByTime(1000);
    // The last line, 40 tall, now starts at the keyboard's top edge.
    scrollFormEndTo(LETTERS.screenY + 40 + FORM_HEIGHT - FIELD_HEIGHT);
    scrollToKeyboard.mockClear();

    onTargetLayout(layout(FORM_HEIGHT), TEN_LINES);

    expect(scrollToKeyboard).toHaveBeenCalledTimes(1);
  });

  // Pins a suggestion longer than the draft: the field takes its full height just after the text is in,
  // while the page is still on its way to the caret.
  it("follows growth that arrives while the page is still scrolling to the caret", () => {
    keyboard.frame = LETTERS;
    const { focus, onTargetLayout, onType, scrollFormEndTo, scrollToKeyboard } = setUp("scroller");
    focus(AT_END);
    onType("Short");
    onTargetLayout(layout(100), "Short");
    vi.advanceTimersByTime(1000);
    scrollFormEndTo(1200);
    onTargetLayout(layout(100), TEN_LINES);
    scrollToKeyboard.mockClear();

    vi.advanceTimersByTime(50);
    onTargetLayout(layout(FORM_HEIGHT), TEN_LINES);

    expect(scrollToKeyboard).toHaveBeenCalledTimes(1);
  });

  // Pins that nothing scrolls against a keyboard of no size, whose top edge is the top of the screen.
  it("does not scroll while the app is in the background", () => {
    const { focus, onTargetLayout, onType, scrollToKeyboard, setClearance } = setUp(
      "scroller",
      BAR,
    );
    focus(AT_END);
    showKeyboard(LETTERS);
    showKeyboard(NO_SIZE);
    scrollToKeyboard.mockClear();

    setClearance(240);
    onType(TEN_LINES);
    onTargetLayout(layout(900), TEN_LINES);

    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins that a rereading writer who switches apps comes back to the same place: iOS reports a keyboard
  // of no size as the app leaves and the real one as it comes back.
  it("ignores the keyboard of no size that iOS reports as the app goes to the background", () => {
    const { focus, scrollFormEndTo, scrollToKeyboard } = setUp("scroller");
    focus(AT_END);
    showKeyboard(LETTERS);
    scrollFormEndTo(1200);
    scrollToKeyboard.mockClear();

    showKeyboard(NO_SIZE);
    showKeyboard(LETTERS);

    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins that the page follows the draft as it wraps onto a new line, which React Native does not do:
  // without it the line being typed goes behind the bar.
  it("scrolls when the target grows, and only then", () => {
    keyboard.frame = LETTERS;
    const { focus, onTargetLayout, scrollToKeyboard } = setUp("scroller");
    onTargetLayout(layout(100), TEN_LINES);
    focus(AT_END);
    scrollToKeyboard.mockClear();

    onTargetLayout(layout(132), TEN_LINES);
    expect(scrollToKeyboard).toHaveBeenCalledTimes(1);

    onTargetLayout(layout(132), TEN_LINES);
    onTargetLayout(layout(100), TEN_LINES);
    expect(scrollToKeyboard).toHaveBeenCalledTimes(1);
  });

  // Pins that a writer who taps an earlier line of a long draft keeps it in view, whatever moves the
  // page: scrolling to the end of the draft would take it off the top of a small phone.
  it("never scrolls the caret's line away", () => {
    const { focus, onTargetLayout, scrollToKeyboard, setClearance } = setUp("scroller", 200);

    focus(ON_LINE_ONE);
    showKeyboard(LETTERS);
    showKeyboard(EMOJI);
    setClearance(210);
    onTargetLayout(layout(900), TEN_LINES);

    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins that a writer who scrolls up to reread, with the keyboard up, sees what they type next.
  it("scrolls back to the caret when the writer types", () => {
    keyboard.frame = LETTERS;
    const { focus, onType, onCaretMove, scrollToKeyboard } = setUp("scroller");
    focus(AT_END);
    scrollToKeyboard.mockClear();

    onCaretMove(AT_END);
    expect(scrollToKeyboard).not.toHaveBeenCalled();

    onType(TEN_LINES);
    vi.runAllTimers();
    expect(scrollToKeyboard).toHaveBeenCalledTimes(1);
  });

  // Pins that a change of text is judged with the caret it leaves: iOS reports the caret second, so
  // deleting the end of a long draft would otherwise scroll to the old place of the caret.
  it("waits for the caret when the writer types", () => {
    keyboard.frame = LETTERS;
    const { focus, onType, onCaretMove, onBlur, scrollToKeyboard } = setUp("scroller", BAR);
    focus(AT_END);
    scrollToKeyboard.mockClear();

    onType(TEN_LINES);
    onCaretMove(ON_LINE_ONE);
    vi.runAllTimers();
    expect(scrollToKeyboard).not.toHaveBeenCalled();

    onType(TEN_LINES);
    onCaretMove(AT_END);
    onBlur();
    vi.runAllTimers();
    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins that a caret reported just after the focus is the one used: with the keyboard up already,
  // as when the writer comes from the name field, the last known caret would be out of date.
  it("waits for the caret when the keyboard is already up", () => {
    keyboard.frame = LETTERS;
    const { focus, scrollToKeyboard } = setUp("scroller", 200);

    focus(ON_LINE_ONE);

    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins that the wait for the caret ends with the focus.
  it("does not scroll for a focus that is lost at once", () => {
    keyboard.frame = LETTERS;
    const { onFocus, onBlur, scrollToKeyboard } = setUp("scroller");

    onFocus();
    onBlur();
    vi.runAllTimers();

    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins that text put in the field while nobody types, such as a suggestion, moves nothing.
  it("does not follow a target that grows without focus, or with no keyboard", () => {
    const { focus, onTargetLayout, scrollToKeyboard } = setUp("scroller");

    onTargetLayout(layout(100), TEN_LINES);
    focus(AT_END);
    onTargetLayout(layout(132), TEN_LINES);

    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins that a field which loses focus before the keyboard opens stops waiting, so the next field
  // to open the keyboard, such as the name field, does not scroll the page to this form.
  it("stops waiting when the field loses focus", () => {
    const { focus, onBlur } = setUp("scroller");

    focus(AT_END);
    onBlur();

    expect(keyboard.listeners.size).toBe(0);
    expect(keyboard.hideListeners.size).toBe(0);
  });

  // Pins that the bar growing after the writer has left the field scrolls nothing.
  it("does not scroll for the clearance once the field has lost focus", () => {
    keyboard.frame = LETTERS;
    const { focus, onBlur, scrollToKeyboard, setClearance } = setUp("scroller", 200);
    focus(AT_END);
    onBlur();
    scrollToKeyboard.mockClear();

    setClearance(240);

    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins that a bar which appears before the keyboard has opened does not scroll the page twice.
  it("leaves the scroll to the keyboard when the clearance changes before it has opened", () => {
    const { focus, scrollToKeyboard, setClearance } = setUp("scroller", 0);
    focus(AT_END);

    setClearance(200);

    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins that a second focus with no blur between does not leave the first one's listener behind.
  it("waits once however often the field takes focus", () => {
    const { focus } = setUp("scroller");

    focus(AT_END);
    focus(AT_END);

    expect(keyboard.listeners.size).toBe(1);
  });

  // Pins that a field which unmounts with the focus, and so gets no blur event, scrolls nothing and
  // stops listening: the next field to open the keyboard would otherwise move the page.
  it("scrolls nothing and stops listening once the field has gone", () => {
    const { focus, target, scrollToKeyboard, setClearance } = setUp("scroller", 200);
    focus(AT_END);
    target.current = null;

    showKeyboard(LETTERS);
    target.current = framed(FORM_HEIGHT, () => 200);
    setClearance(240);

    expect(keyboard.listeners.size).toBe(0);
    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins that a page without the scroll method, such as a test render, is left alone instead of
  // throwing.
  it("does nothing when the page cannot scroll to the keyboard", () => {
    keyboard.frame = LETTERS;
    const { focus } = setUp({});

    expect(() => {
      focus(AT_END);
    }).not.toThrow();
  });
});
