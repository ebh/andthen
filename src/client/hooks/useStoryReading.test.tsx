import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type { StoryView } from "../../shared/api";
import type { PassagePlace } from "../logic/marginPlaces";
import { storyLayout } from "../logic/storyLayout";
import { announcement } from "../platform/platformAnnounce";
import { createTextPlaces } from "../platform/platformTextPlaces";
import { ME, OTHER, THIRD, passageBy, storyView } from "../testing/testFixtures";
import { useStoryReading } from "./useStoryReading";

const reach = vi.hoisted(() => vi.fn<(storyId: string, passageId: string) => void>());
vi.mock("../services/lastReadPassage", () => ({ lastReadPassage: { reach } }));

const VIEWPORT = 600;
const TOP_ROOM = 64;

const base = storyView({ participants: [ME, OTHER, THIRD], holderId: OTHER, lastWriterId: ME });
const passages = [passageBy(OTHER, "c1", "The lamp went out."), passageBy(ME, "c2", "A knock.")];
const short: StoryView = { ...base, passages, lastReadPassageId: "c2" };
const withAnother: StoryView = {
  ...short,
  passages: [...passages, passageBy(THIRD, "c3", "Nobody moved.")],
};
const withMine: StoryView = { ...short, passages: [...passages, passageBy(ME, "c3", "I ran.")] };

beforeEach(() => {
  reach.mockClear();
});

// Pins that a story shorter than the screen, whose page changes neither its size nor its place,
// still counts what the reader has in front of them as read.
it("saves a passage that arrives on a page that does not move", () => {
  const page = openShortStory();

  page.show(withAnother);

  expect(page.reached()).toEqual(["c3"]);
  expect(announcement.getSnapshot()).toBe("Kim added a passage. It’s Sam’s turn.");
  page.placed();
  expect(page.reached()).toEqual(["c3"]);
  // Someone else's passage must not take the field from a writer who is typing.
  expect(page.focusEnd).not.toHaveBeenCalled();
});

// Pins that a passage the writing bar covers is still new to the reader the next time they open the
// story.
it("saves a passage only once it is clear of the writing bar", () => {
  const page = openShortStory();
  page.moveLine("c3", 480);
  page.change({ coveredBelow: 60 });

  page.show(withAnother);
  expect(page.reached()).toEqual([]);
  page.scrolls(40);

  expect(page.reached()).toEqual(["c3"]);
});

it("says the reader's own passage was added, and moves them on from the field, once", () => {
  const page = openShortStory();

  page.show(withMine);
  page.placed();

  expect(announcement.getSnapshot()).toBe("Added. It’s Sam’s turn.");
  expect(page.focusEnd).toHaveBeenCalledOnce();
});

it.each([{ storyCovered: true }, { inFront: false }])(
  "counts nothing as read while the story is hidden by %j, and catches up after",
  (hidden) => {
    const page = openShortStory();
    page.change(hidden);
    page.show(withAnother);
    page.scrolls(1);
    expect(page.reached()).toEqual([]);

    page.change({ storyCovered: false, inFront: true });

    expect(page.reached()).toEqual(["c3"]);
  },
);

// Pins that starting to write ends the way down to the end of the story: the line being typed must
// stay in view as the page grows.
it("stops following the end of the story once the writer's line is followed", () => {
  vi.useFakeTimers();
  const page = openShortStory();
  act(() => {
    page.reading().scroll.goToEnd();
    page.reading().scroll.followCaret(0);
  });
  page.scrollTo.mockClear();

  page.scrolls(0, 2000);

  expect(page.scrollTo).not.toHaveBeenCalled();
  vi.useRealTimers();
});

// Pins that the bar never hides the end of a passage nobody is typing in: a failed send or a lost
// turn adds a line to the bar, and that must not cover the words it is about.
it.each([
  { scrolledTo: 300, moves: [332] },
  { scrolledTo: 40, moves: [] },
])(
  "keeps the end of a draft above a bar that grows, unless the writer went to reread ($scrolledTo)",
  ({ scrolledTo, moves }) => {
    const page = openShortStory();
    page.reading().scroll.bodyRef(placedAt(0, 900));
    page.reading().scroll.fieldRef(placedAt(690, 64));
    page.change({ draftIsEmpty: false, coveredBelow: 60 });
    page.scrolls(0, 1000);
    page.scrolls(299, 1000);
    page.scrolls(scrolledTo, 1000);
    page.scrollTo.mockClear();

    page.change({ coveredBelow: 100 });
    page.scrolls(scrolledTo, 1040);

    expect(page.scrollTo.mock.calls.map(([{ y }]) => y)).toEqual(moves);
  },
);

// Pins that blocking or unblocking someone keeps the passage the reader acted on where it was, though
// every one of that writer's passages above it changes length. The second change can start before the
// first has settled, as when "Undo" is pressed at once.
it("keeps the reader's place while the passages above change length", async () => {
  vi.useFakeTimers();
  const page = openShortStory();
  page.scrolls(0, 2000);
  page.scrolls(40, 2000);
  await act(() => page.reading().scroll.keepPlaceDuring(Promise.resolve(), "c3"));
  const undone = page.reading().scroll.keepPlaceDuring(Promise.resolve(), "c3");
  act(() => {
    vi.advanceTimersByTime(1500);
  });
  await act(() => undone);
  page.scrollTo.mockClear();

  page.moveLine("c3", 164);
  page.scrolls(40, 2100);
  expect(page.scrollTo.mock.calls).toEqual([[{ y: 140, animated: false }]]);

  act(() => {
    vi.advanceTimersByTime(3000);
  });
  page.scrollTo.mockClear();
  page.moveLine("c3", 264);
  page.scrolls(140, 2200);
  expect(page.scrollTo).not.toHaveBeenCalled();
  vi.useRealTimers();
});

// Pins that a bar growing over a field that is being typed in brings the end of the field up too when
// it fits, and otherwise moves the page only as far as the line being typed needs.
it.each([
  { what: "the end of a short draft", height: 64, target: 346 },
  { what: "a caret at the start of a draft too long to fit", height: 900, target: 314 },
])("shows $what above a bar that grows while the writer types", ({ height, target }) => {
  const page = openShortStory();
  page.reading().scroll.bodyRef(placedAt(0, 1700));
  page.reading().scroll.fieldRef(placedAt(690, height));
  page.change({ draftIsEmpty: false, coveredBelow: 60, fieldFocused: true });
  page.scrolls(0, 1800);
  act(() => {
    page.reading().scroll.caretLineAt(32);
  });
  page.scrolls(290, 1800);
  page.scrollTo.mockClear();

  page.change({ coveredBelow: 114 });
  page.scrolls(290, 1854);

  expect(page.scrollTo.mock.calls.map(([{ y }]) => y)).toEqual([target]);
});

function placedAt(top: number, height: number): HTMLElement {
  const node = document.createElement("div");
  node.getBoundingClientRect = () => new DOMRect(0, top, 100, height);

  return node;
}

function openShortStory() {
  const measured = new Map<string, PassagePlace>(
    ["c1", "c2", "c3"].map((id, index) => [
      id,
      { lineTop: index * 32, lineHeight: 32, bottom: (index + 1) * 32 },
    ]),
  );
  const places = {
    ...createTextPlaces(),
    measure: () => measured,
    subscribe: () => () => undefined,
  };
  const focusEnd = vi.fn<() => void>();
  let facts: Parameters<typeof useStoryReading>[0] = {
    storyId: "abc12",
    view: short,
    layout: storyLayout({ isWeb: true, width: 390, height: 844, textScale: 1 }),
    places,
    topRoom: TOP_ROOM,
    topInset: 0,
    coveredBelow: 0,
    keyboardUp: false,
    fieldFocused: false,
    toolsInPage: false,
    draftIsEmpty: true,
    headline: "It’s Sam’s turn",
    storyCovered: false,
    inFront: true,
    onOwnPassageAdded: () => undefined,
    focusEnd,
  };
  const { result, rerender } = renderHook(() => useStoryReading(facts));
  const scrollTo = vi.fn<(options: { y: number; animated: boolean }) => void>();
  result.current.scroll.scroller.attach({ scrollTo });

  const placed = (): void => {
    act(() => {
      result.current.placed();
    });
  };
  const change = (next: Partial<typeof facts>): void => {
    const key = result.current.placedKey;
    facts = { ...facts, ...next };
    rerender();
    // As the page does: what carries the key is laid out again.
    if (result.current.placedKey !== key) {
      placed();
    }
  };
  const scrolls = (y: number, contentHeight = VIEWPORT): void => {
    act(() => {
      const { moved, scroll } = result.current;
      moved(scroll.scroller.moved({ y, contentHeight, viewportHeight: VIEWPORT }));
    });
  };
  scrolls(0);

  return {
    reading: () => result.current,
    reached: () => reach.mock.calls.map(([, passageId]) => passageId),
    show: (view: StoryView) => {
      change({ view });
    },
    change,
    placed,
    scrolls,
    scrollTo,
    focusEnd,
    moveLine: (id: string, lineTop: number) => {
      measured.set(id, { lineTop, lineHeight: 32, bottom: lineTop + 32 });
    },
  };
}
