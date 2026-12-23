import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { storyLayout } from "../logic/storyLayout";
import type { OpeningPlace } from "../logic/storyOpening";
import { createTextPlaces } from "../platform/platformTextPlaces.native";
import { useStoryScroll } from "./useStoryScroll";

vi.mock("tamagui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("tamagui")>()),
  isWeb: false,
}));

const TOP_ROOM = 64;
const LONGEST_JUMP_MS = 600;
const LONGEST_OPENING_MS = 3000;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});

afterEach(() => {
  vi.useRealTimers();
});

// Pins that a store app, which draws a jump later than it is asked for, never shows the story at
// its start and then leaps to its end.
it("shows a story opening at its end once the jump there is reported", () => {
  const page = openAtEnd();
  expect(page.hook().opened).toBe(false);

  page.move({ y: 1400 });

  expect(page.hook().opened).toBe(true);
});

it("shows it anyway when the jump is never reported", () => {
  const page = openAtEnd();

  act(() => {
    vi.advanceTimersByTime(LONGEST_JUMP_MS - 1);
  });
  expect(page.hook().opened).toBe(false);
  act(() => {
    vi.advanceTimersByTime(1);
  });

  expect(page.hook().opened).toBe(true);
});

// Pins the order React Native reports in: the lines of a text while it lays the page out, then the
// page's size, and the row the text is in last of all.
it("opens after the writer's own passage when its row is the last thing measured", () => {
  const page = openPage({ type: "after-mine", passageId: "p3" });
  page.measureLines("p3");
  page.move({ viewportHeight: 600 });
  page.move({ contentHeight: 2000 });
  expect(page.scrolls).toEqual([]);

  page.measureRow(1000);
  expect(page.scrolls).toEqual([1000 + TOP_ROOM - 600 * 0.26]);
  page.move({ y: 908 });

  expect(page.hook().opened).toBe(true);
});

it.each<OpeningPlace>([
  { type: "end" },
  { type: "new", passageId: "p3" },
  { type: "after-mine", passageId: "p3" },
])("shows a story opening at $type in the end, whatever is never reported", (opening) => {
  const page = openPage(opening);

  act(() => {
    vi.advanceTimersByTime(LONGEST_OPENING_MS - 1);
  });
  expect(page.hook().opened).toBe(false);
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(page.hook().opened).toBe(true);
});

it("notes what is read once the reader scrolls a story that was never placed", () => {
  const page = openPage({ type: "after-mine", passageId: "p3" });
  page.move({ viewportHeight: 600, contentHeight: 2000 });
  act(() => {
    vi.advanceTimersByTime(LONGEST_OPENING_MS);
  });

  page.hook().scroller.grabbed();
  page.move({ y: 300 });

  expect(page.hook().isPlaced()).toBe(true);
});

function openAtEnd() {
  const page = openPage({ type: "end" });
  page.move({ viewportHeight: 600, contentHeight: 2000 });

  return page;
}

function openPage(opening: OpeningPlace) {
  const places = createTextPlaces();
  const scrolls: number[] = [];
  const facts = {
    layout: storyLayout({ isWeb: false, width: 390, height: 844, textScale: 1 }),
    places,
    opening,
    topRoom: TOP_ROOM,
    topInset: 0,
    coveredBelow: 0,
    keyboardUp: false,
    fieldFocused: false,
    toolsInPage: false,
    draftIsEmpty: true,
    passageCount: 3,
    followsEnd: false,
    justAdded: false,
    keepsBar: false,
  };
  const { result } = renderHook(() => useStoryScroll(facts));
  result.current.scroller.attach({
    scrollTo: ({ y }: { y: number }) => {
      scrolls.push(y);
    },
  });
  act(() => {
    result.current.bodyRef({});
  });
  const linesPlaced = () => {
    result.current.linesPlaced();
  };

  return {
    hook: () => result.current,
    scrolls,
    move: (change: { y?: number; viewportHeight?: number; contentHeight?: number }) => {
      act(() => {
        result.current.moved(result.current.scroller.moved(change));
      });
    },
    measureLines: (passageId: string) => {
      const props = places.paragraphProps("row", [{ id: passageId, length: 4 }], linesPlaced);
      act(() => {
        props.onTextLayout?.({ nativeEvent: { lines: [{ text: "Text", y: 0, height: 32 }] } });
      });
    },
    measureRow: (y: number) => {
      act(() => {
        places.rowProps("row", linesPlaced).onLayout?.({ nativeEvent: { layout: { y } } });
      });
    },
  };
}
