import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PassagePlace } from "../logic/marginPlaces";
import { storyLayout } from "../logic/storyLayout";
import { createTextPlaces } from "../platform/platformTextPlaces";
import { useStoryScroll, type StoryScrollFacts } from "./useStoryScroll";

const VIEWPORT = 600;
const CONTENT = 2000;
const TOP_ROOM = 64;
const SETTLES_MS = 2000;

const phone = storyLayout({ isWeb: true, width: 390, height: 844, textScale: 1 });

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});

afterEach(() => {
  vi.useRealTimers();
});

// A block or an unblock changes how long passages above the reader are.
describe("the reader's place while text above it changes", () => {
  it("keeps the passage acted on where it was, and lets go once the text has settled", async () => {
    const page = setUp({});
    page.userScrolls(500);
    page.place("c1", 100);
    page.place("c2", 700);

    await page.keepPlaceDuring("c2");
    page.place("c2", 640);
    page.textMoves();
    expect(page.scrolls()).toEqual([440]);

    act(() => {
      vi.advanceTimersByTime(SETTLES_MS);
    });
    page.place("c2", 900);
    page.textMoves();
    page.resize(CONTENT + 100);
    expect(page.scrolls()).toEqual([440]);
  });

  it("keeps the first passage in view when the one acted on is not on the screen", async () => {
    const page = setUp({});
    page.userScrolls(500);
    page.place("c2", 700);

    await page.keepPlaceDuring(null);
    page.place("c2", 760);
    page.resize(CONTENT + 60);

    expect(page.scrolls()).toEqual([560]);
  });

  it("takes the reader's own scroll meanwhile as their new place", async () => {
    const page = setUp({});
    page.userScrolls(500);
    page.place("c2", 700);
    await page.keepPlaceDuring("c2");

    page.userScrolls(400);
    page.place("c2", 750);
    page.textMoves();

    expect(page.scrolls()).toEqual([450]);
  });

  it("leaves a writer who is typing to their own line", async () => {
    const page = setUp({ fieldFocused: true });
    page.userScrolls(500);
    page.place("c2", 700);

    await page.keepPlaceDuring("c2");
    page.place("c2", 640);
    page.textMoves();

    expect(page.scrolls()).toEqual([]);
  });
});

describe("the end of a draft", () => {
  it("stays above a writing bar that grows", () => {
    const page = setUp({ fieldFocused: true, coveredBelow: 100 });
    page.field(900, 160);
    page.resize(CONTENT);
    act(() => {
      page.hook().caretLineAt(64);
      page.hook().followCaret(0);
      vi.advanceTimersByTime(1);
    });
    const followed = page.scrolls().at(-1) ?? 0;

    page.change({ coveredBelow: 180 });
    page.resize(CONTENT + 80);

    // The line being typed moves up by the bar's growth, and by the draft below it.
    expect(page.scrolls().at(-1)).toBe(followed + 80 + 96);
  });

  it("is shown again when the page changes size after the field lost focus", () => {
    const page = setUp({ fieldFocused: true, coveredBelow: 100 });
    page.field(900, 64);
    page.resize(CONTENT);
    act(() => {
      page.hook().caretLineAt(64);
      page.hook().followCaret(0);
      vi.advanceTimersByTime(1);
    });
    const before = page.scrolls().length;

    page.change({ fieldFocused: false });
    page.field(900, 160);
    page.resize(CONTENT + 96);

    expect(page.scrolls().length).toBe(before + 1);
  });
});

function element(top: number, height: number) {
  return { getBoundingClientRect: () => ({ top, height }) };
}

function setUp(overrides: Partial<StoryScrollFacts>) {
  const measured = new Map<string, PassagePlace>();
  const listeners = new Set<() => void>();
  const places = {
    ...createTextPlaces(),
    bodyRef: () => undefined,
    measure: () => measured,
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
  let facts: StoryScrollFacts = {
    layout: phone,
    places,
    opening: { type: "start" },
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
  result.current.scroller.attach({ scrollTo });
  result.current.bodyRef(element(0, 800));

  const move = (change: { y?: number; viewportHeight?: number; contentHeight?: number }) => {
    act(() => {
      result.current.moved(result.current.scroller.moved(change));
    });
  };
  const resize = (contentHeight: number) => {
    move({ viewportHeight: VIEWPORT, contentHeight });
  };
  resize(CONTENT);

  return {
    hook: () => result.current,
    scrolls: () => scrollTo.mock.calls.map(([{ y }]) => y),
    resize,
    userScrolls: (y: number) => {
      vi.advanceTimersByTime(1000);
      move({ y });
    },
    place: (passageId: string, lineTop: number) => {
      measured.set(passageId, { lineTop, lineHeight: 32, bottom: lineTop + 32 });
    },
    keepPlaceDuring: async (passageId: string | null) => {
      await act(async () => {
        await result.current.keepPlaceDuring(Promise.resolve(), passageId);
      });
    },
    textMoves: () => {
      act(() => {
        listeners.forEach((listener) => {
          listener();
        });
      });
    },
    field: (top: number, height: number) => {
      result.current.fieldRef(element(top, height));
    },
    change: (next: Partial<StoryScrollFacts>) => {
      facts = { ...facts, ...next };
      rerender();
    },
  };
}
