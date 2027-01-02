import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PassagePlace } from "../logic/marginPlaces";
import type { OpeningPlace } from "../logic/storyOpening";
import { storyLayout } from "../logic/storyLayout";
import { createTextPlaces } from "../platform/platformTextPlaces";
import { useStoryScroll, type StoryScroll, type StoryScrollFacts } from "./useStoryScroll";

// The real store starts off and may turn on a moment later, so a test would depend on when it ran.
vi.mock("../services/reduceMotion", () => ({
  reduceMotion: { getSnapshot: () => false, subscribe: () => () => undefined },
}));

const VIEWPORT = 600;
const CONTENT = 2000;
const END = CONTENT - VIEWPORT;
const TOP_ROOM = 64;

const phone = storyLayout({ isWeb: true, width: 390, height: 844, textScale: 1 });
const pad = storyLayout({ isWeb: true, width: 800, height: 900, textScale: 1 });
const desk = storyLayout({ isWeb: true, width: 1440, height: 900, textScale: 1 });

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("where the page opens", () => {
  it("shows a story that opens at its start at once, without moving", () => {
    const page = setUp({ opening: { type: "start" } });

    expect(page.hook().opened).toBe(true);
    page.report();
    expect(page.scrolls()).toEqual([]);
  });

  it("goes to the end once the page has a size, and shows the story only then", () => {
    const page = setUp({ opening: { type: "end" } });
    expect(page.hook().opened).toBe(false);
    page.report({ contentHeight: 0 });
    expect(page.hook().opened).toBe(false);

    page.report();

    expect(page.scrolls()).toEqual([END]);
    expect(page.hook().opened).toBe(true);
    expect(page.hook().isPlaced()).toBe(true);
  });

  it("puts the new-passages mark a quarter of the way down", () => {
    const page = setUp({ opening: { type: "new", passageId: "c2" } });
    page.hook().markRef(element(1000, 40));

    page.report();

    expect(page.scrolls()).toEqual([1000 + TOP_ROOM - VIEWPORT * 0.26]);
  });

  it("opens after the reader's own passage, waiting until its line has been measured", () => {
    const page = setUp({ opening: { type: "after-mine", passageId: "c2" } });
    page.report();
    expect(page.hook().opened).toBe(false);
    expect(page.hook().isPlaced()).toBe(false);

    page.place("c2", 500);
    act(() => {
      page.hook().linesPlaced();
    });

    expect(page.scrolls()).toEqual([500 + TOP_ROOM - VIEWPORT * 0.26]);
    expect(page.hook().opened).toBe(true);
  });

  // Pins that the page stops placing itself once the reader has moved it.
  it("leaves a reader who has scrolled where they are when the page changes size", () => {
    const page = setUp({ opening: { type: "end" } });
    page.report();
    page.userScrolls(300);

    page.report({ contentHeight: CONTENT + 100 });

    expect(page.scrolls()).toEqual([END]);
    act(() => {
      page.hook().linesPlaced();
    });
    expect(page.scrolls()).toEqual([END]);
  });
});

describe("a passage that arrives", () => {
  it.each([
    { followsEnd: true, moves: [END, END + 100] },
    { followsEnd: false, moves: [END] },
  ])("follows it down only when followsEnd is $followsEnd", ({ followsEnd, moves }) => {
    const page = setUp({ opening: { type: "end" } });
    page.report();

    page.change({ passageCount: 3, followsEnd });
    page.report({ contentHeight: CONTENT + 100 });

    expect(page.scrolls()).toEqual(moves);
  });

  it("keeps following the end as the page grows, until the reader scrolls", () => {
    const page = setUp({});
    page.report();
    act(() => {
      page.hook().goToEnd();
    });
    page.report({ contentHeight: CONTENT + 100 });
    expect(page.scrolls()).toEqual([END, END + 100]);

    page.userScrolls(200);
    page.report({ contentHeight: CONTENT + 200 });

    expect(page.scrolls()).toEqual([END, END + 100]);
  });

  // Pins that a passage added above the field a writer is typing in does not move their line.
  it("keeps the field where it is on screen for a writer who is typing", () => {
    const page = setUp({ fieldFocused: true });
    page.field(900);
    page.report();
    act(() => {
      page.hook().caretLineAt(64);
    });
    page.userScrolls(540);
    const before = page.scrolls().length;

    page.field(960);
    page.change({ passageCount: 3 });
    page.report({ contentHeight: CONTENT + 60 });

    expect(page.scrolls().slice(before)).toContain(540 + 60);
  });
});

describe("the bar", () => {
  it("hides as a phone reader scrolls down, and comes back when asked", () => {
    const page = setUp({});
    page.report();

    page.userScrolls(300);
    expect(page.hook().barHidden).toBe(true);

    act(() => {
      page.hook().showBar();
    });
    expect(page.hook().barHidden).toBe(false);
  });

  it.each([
    { name: "something covers the page", facts: { keepsBar: true } },
    { name: "the writer is typing", facts: { fieldFocused: true } },
    { name: "the screen is a desk", facts: { layout: desk } },
  ])("stays while $name", ({ facts }) => {
    const page = setUp(facts);
    page.report();

    page.userScrolls(300);

    expect(page.hook().barHidden).toBe(false);
  });
});

describe("following the caret", () => {
  it.each([
    { name: "above the writing bar", facts: {}, target: 542 },
    { name: "with more room under an empty draft", facts: { draftIsEmpty: true }, target: 584 },
    {
      name: "above the tools that sit in the page",
      facts: { toolsInPage: true, layout: pad },
      target: 520,
    },
  ])("scrolls the caret's line clear $name", ({ facts, target }) => {
    const page = setUp({ coveredBelow: 100, fieldFocused: true, ...facts });
    page.field(900);
    page.hook().toolsRef(element(980, 48));
    page.report();

    act(() => {
      page.hook().caretLineAt(64);
    });

    expect(page.scrolls()).toEqual([target]);
  });

  it("does nothing for a field that is not focused, then follows it after a wait when asked", () => {
    const page = setUp({ coveredBelow: 100 });
    page.field(900);
    page.report();
    act(() => {
      page.hook().caretLineAt(64);
    });
    expect(page.scrolls()).toEqual([]);

    act(() => {
      page.hook().followCaret(60);
      vi.advanceTimersByTime(59);
    });
    expect(page.scrolls()).toEqual([]);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(page.scrolls()).toEqual([542]);
  });

  // Pins that a writer who scrolls up to reread is not pulled back as the field grows.
  it("stops following once the writer scrolls away from the caret", () => {
    const page = setUp({ coveredBelow: 100, fieldFocused: true });
    page.field(900);
    page.report();
    act(() => {
      page.hook().caretLineAt(64);
    });

    page.userScrolls(10);
    page.report({ contentHeight: CONTENT + 32 });

    expect(page.scrolls()).toEqual([542]);
  });

  // Pins that a letter typed right after End on a Mac is seen. End leaves the caret where it was and
  // scrolls, and the letter comes while the browser is still on its way.
  it("comes back to a letter typed while the browser was scrolling somewhere else", () => {
    const page = typedALetter();

    page.report({ y: END });
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(page.scrolls()).toHaveLength(2);
    const { top, bottom } = page.hook().range();
    expect(top).toBeLessThan(900);
    expect(bottom).toBeGreaterThan(900 + 64);
  });

  // Pins that only a scroll by hand after the letter leaves the writer there, not one before it.
  it("comes back to a letter from a writer who had scrolled by hand before they typed it", () => {
    const page = typedALetter({ scrolledByHandFirst: true });

    page.report({ y: END });
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(page.scrolls()).toHaveLength(2);
  });

  it.each([
    [
      "presses another key",
      (page: StoryScroll) => {
        page.keyPressed();
      },
    ],
    [
      "turns the wheel",
      (page: StoryScroll) => {
        page.scroller.grabbed();
      },
    ],
    [
      "leaves the field",
      (page: StoryScroll) => {
        page.leaveCaret();
      },
    ],
  ])("leaves a writer where they went, who after a letter %s", (_what, then) => {
    const page = typedALetter();

    act(() => {
      then(page.hook());
    });
    page.report({ y: END });
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(page.scrolls()).toEqual([542]);
  });
});

describe("what is on the screen", () => {
  it("says when the end is in view", () => {
    const page = setUp({});
    page.report();
    expect(page.hook().endInView).toBe(false);

    page.userScrolls(END - 100);

    expect(page.hook().endInView).toBe(true);
  });

  it.each([
    { name: "a phone, field below", layout: phone, field: 700, tools: null, below: true },
    { name: "a phone, field in view", layout: phone, field: 300, tools: null, below: false },
    { name: "a desk, tools below", layout: desk, field: 300, tools: 600, below: true },
    { name: "a desk, tools in view", layout: desk, field: 300, tools: 400, below: false },
    { name: "a pad, tools below", layout: pad, field: 300, tools: 480, below: true },
  ])("says whether the field is below the screen on $name", ({ layout, field, tools, below }) => {
    const page = setUp({ layout });
    page.field(field);
    if (tools !== null) {
      page.hook().toolsRef(element(tools, 48));
    }

    page.report();

    expect(page.hook().fieldBelowScreen).toBe(below);
  });

  it("gives the part of the story on the screen, measured from the story's top", () => {
    const page = setUp({});
    page.report();
    page.userScrolls(300);

    expect(page.hook().range()).toEqual({ top: 300 - TOP_ROOM, bottom: 900 - TOP_ROOM });
  });
});

describe("going somewhere", () => {
  it("lands a passage a third of the way down, and ignores one it has not measured", () => {
    const page = setUp({});
    page.report();
    act(() => {
      page.hook().goToPassage("c2", false);
    });
    expect(page.scrolls()).toEqual([]);

    page.place("c2", 800);
    act(() => {
      page.hook().goToPassage("c2", false);
    });

    expect(page.scrolls()).toEqual([800 + TOP_ROOM - VIEWPORT * 0.35]);
  });

  it("goes back to the start", () => {
    const page = setUp({ opening: { type: "end" } });
    page.report();

    act(() => {
      page.hook().goToStart();
    });

    expect(page.scrolls()).toEqual([END, 0]);
  });

  it("brings suggestions under the field into view, keeping some of the draft above", () => {
    const page = setUp({});
    page.field(900);
    page.hook().suggestionsRef(element(1100, 200));
    page.report();

    act(() => {
      page.hook().goToSuggestions();
    });

    // The field's top less the bar and the room kept for the draft, which is above the list's end.
    expect(page.scrolls()).toEqual([1100 + TOP_ROOM + 200 + 16 - VIEWPORT]);
  });

  // Pins that turning a tablet does not leave the suggestions below the screen, and does not bring
  // back ones the reader had scrolled away from.
  it.each([
    { title: "still shows", scrolledTo: 750, moves: [1100 + TOP_ROOM + 200 + 16 - 400] },
    { title: "has scrolled away from", scrolledTo: 0, moves: [] },
  ])("keeps suggestions that the reader $title in view on a turned screen", (reader) => {
    const page = setUp({ toolsInPage: true, layout: pad });
    page.field(900);
    page.hook().suggestionsRef(element(1100, 200));
    page.report();
    act(() => {
      page.hook().goToSuggestions();
    });
    // The page gets there before the reader moves it.
    page.report({ y: 1100 + TOP_ROOM + 200 + 16 - VIEWPORT });
    page.userScrolls(reader.scrolledTo);
    const before = page.scrolls().length;

    page.report({ viewportHeight: 400 });

    expect(page.scrolls().slice(before)).toEqual(reader.moves);
  });

  // Pins that a long draft above the suggestions never keeps them off the screen, and that ones
  // already in view stay where they are.
  it.each([
    { title: "are below", from: 0, height: 200, ends: 1100 + TOP_ROOM + 200 + 16 - VIEWPORT },
    { title: "are above", from: 1500, height: 200, ends: 1100 + TOP_ROOM + 200 + 16 - VIEWPORT },
    { title: "are taller than the screen", from: 0, height: 900, ends: 1100 },
    { title: "are in view", from: 900, height: 200, ends: 900 },
  ])("shows suggestions under a long draft when they $title", ({ from, height, ends }) => {
    const page = setUp({ toolsInPage: true, layout: pad });
    page.field(300);
    page.hook().suggestionsRef(element(1100, height));
    page.report();
    page.userScrolls(from);

    act(() => {
      page.hook().goToSuggestions();
    });

    expect(page.scrolls().at(-1) ?? from).toBe(ends);
  });

  it("holds the reader's place when the story above them grows", () => {
    const page = setUp({});
    let height = 800;
    page.hook().bodyRef({ getBoundingClientRect: () => ({ top: 0, height }) });
    page.report();
    page.userScrolls(300);

    act(() => {
      page.hook().withoutMoving(() => {
        height = 850;
      });
    });

    expect(page.scrolls()).toEqual([350]);
  });
});

/** A writer whose letter has just gone in, on a line the page shows. */
function typedALetter({ scrolledByHandFirst = false } = {}) {
  const page = setUp({ coveredBelow: 100, fieldFocused: true });
  page.field(900);
  page.report();
  act(() => {
    page.hook().caretLineAt(64);
  });
  page.userScrolls(542);
  act(() => {
    vi.advanceTimersByTime(1000);
    if (scrolledByHandFirst) {
      page.hook().scroller.grabbed();
    }
    page.hook().followCaret(0);
    vi.advanceTimersByTime(0);
  });

  return page;
}

function element(top: number, height: number) {
  return { getBoundingClientRect: () => ({ top, height }) };
}

function setUp(overrides: Partial<StoryScrollFacts>) {
  const measured = new Map<string, PassagePlace>();
  const places = { ...createTextPlaces(), bodyRef: () => undefined, measure: () => measured };
  let facts: StoryScrollFacts = {
    layout: phone,
    places,
    opening: { type: "start" } satisfies OpeningPlace,
    topRoom: TOP_ROOM,
    topInset: 0,
    coveredBelow: 0,
    keyboardUp: false,
    fieldFocused: false,
    toolsInPage: false,
    draftIsEmpty: false,
    passageCount: 2,
    followsEnd: false,
    justAdded: false,
    keepsBar: false,
    ...overrides,
  };
  const { result, rerender } = renderHook(() => useStoryScroll(facts));
  const scrollTo = vi.fn<(options: { y: number; animated: boolean }) => void>();
  const hook = (): StoryScroll => result.current;
  hook().scroller.attach({ scrollTo });
  hook().bodyRef(element(0, 800));

  // As `PageScroll` does: the scroller first, then the page.
  const move = (change: { y?: number; viewportHeight?: number; contentHeight?: number }) => {
    act(() => {
      hook().moved(hook().scroller.moved(change));
    });
  };

  return {
    hook,
    scrolls: () => scrollTo.mock.calls.map(([{ y }]) => y),
    report: (size: { y?: number; viewportHeight?: number; contentHeight?: number } = {}) => {
      move({ viewportHeight: VIEWPORT, contentHeight: CONTENT, ...size });
    },
    userScrolls: (y: number) => {
      // The page's own scroll is over by the time a person moves it.
      vi.advanceTimersByTime(1000);
      move({ y });
    },
    place: (passageId: string, lineTop: number) => {
      measured.set(passageId, { lineTop, lineHeight: 32, bottom: lineTop + 32 });
    },
    field: (top: number) => {
      hook().fieldRef(element(top, 64));
    },
    change: (next: Partial<StoryScrollFacts>) => {
      facts = { ...facts, ...next };
      rerender();
    },
  };
}
