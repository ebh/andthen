import { useRef, useState } from "react";
import { isWeb } from "tamagui";

import { afterScroll, BAR_SHOWN, type ScrollPosition } from "../logic/barHiding";
import { caretScroll } from "../logic/caretScroll";
import { openingScroll, type OpeningPlace } from "../logic/storyOpening";
import type { StoryLayout } from "../logic/storyLayout";
import type { TextPlaces } from "../platform/platformTextPlaces";
import { updateThen } from "../platform/platformCommit";
import { createPageScroller, type PageScroller } from "../services/pageScroller";
import { reduceMotion } from "../services/reduceMotion";
import { heightOf, topWithin } from "../services/pageMeasure";

import { useFontScale } from "./useFontScale";
import { useStore } from "./useStore";

export interface StoryScrollFacts {
  layout: StoryLayout;
  places: TextPlaces;
  opening: OpeningPlace;
  topRoom: number;
  /** The part of `topRoom` that stays covered with the page bar away. */
  topInset: number;
  coveredBelow: number;
  keyboardUp: boolean;
  fieldFocused: boolean;
  toolsInPage: boolean;
  draftIsEmpty: boolean;
  passageCount: number;
  followsEnd: boolean;
  /** The last passage to arrive is the reader's own, just added. */
  justAdded: boolean;
  keepsBar: boolean;
}

export interface StoryScroll {
  scroller: PageScroller;
  bodyRef: (node: unknown) => void;
  markRef: (node: unknown) => void;
  fieldRef: (node: unknown) => void;
  /** The text laid out again up to the caret, which ends at the caret's line. */
  caretRef: (node: unknown) => void;
  toolsRef: (node: unknown) => void;
  suggestionsRef: (node: unknown) => void;
  barHidden: boolean;
  fieldBelowScreen: boolean;
  endInView: boolean;
  opened: boolean;
  moved: (position: ScrollPosition) => void;
  linesPlaced: () => void;
  caretLineAt: (bottom: number) => void;
  followCaret: (afterMs: number) => void;
  /** A key was pressed, which may scroll the page: the last letter typed no longer decides its place. */
  keyPressed: () => void;
  /** The writer has left the field. A draft whose end shows keeps showing it, and no other moves. */
  leaveCaret: () => void;
  goToPassage: (passageId: string, animated: boolean) => void;
  goToStart: () => void;
  goToEnd: () => void;
  showBar: () => void;
  goToSuggestions: () => void;
  isPlaced: () => boolean;
  range: () => { top: number; bottom: number };
  withoutMoving: (change: () => void) => void;
  keepPlaceDuring: <T>(request: Promise<T>, passageId: string | null) => Promise<T>;
}

interface PlaceInView {
  passageId: string;
  /** How far the passage starts below the top of the page. */
  below: number;
}

interface Nodes {
  body: unknown;
  mark: unknown;
  field: unknown;
  caret: unknown;
  tools: unknown;
  suggestions: unknown;
}

const NEAR_END = 160;
const LANDS_AT = 0.35;
const LEAST_LINES_TO_TYPE_IN = 2;
const TOOLS_HEIGHT = 48;
const CARET_ROOM = 14;
const EMPTY_CARET_ROOM = 56;
const TOOLS_ROOM = 28;
const DESK_TOP = 20;
const SUGGESTIONS_ROOM = 16;
const DRAFT_ROOM = 70;
// A store app draws its jump later than it is asked for, and reports it once it is drawn.
const LONGEST_JUMP_MS = 600;
// A story is shown by then, wherever it is, even if what its opening place needs is never reported.
const LONGEST_OPENING_MS = 3000;
// A store app reports where its text now is some time after it is drawn.
const TEXT_SETTLES_MS = 2000;
// The keyboard and the writing bar come within this long of the focus that brings them.
const SETTLES_AFTER_FOCUS_MS = 1000;

// A browser on a Mac scrolls to the end for the End key and leaves the caret behind. A letter typed at
// once brings the page back, and the scroll still under way then takes it off again.
const BROWSER_SCROLL_MS = 300;

export function useStoryScroll(facts: StoryScrollFacts): StoryScroll {
  const { layout, places, topRoom, fieldFocused } = facts;
  const still = useStore(reduceMotion);
  const textScale = useFontScale();
  const [scroller] = useState(createPageScroller);
  const [barHidden, setBarHidden] = useState(false);
  const [fieldBelowScreen, setFieldBelowScreen] = useState(false);
  const [endInView, setEndInView] = useState(false);
  const [shownHeight, setShownHeight] = useState(0);
  const [opened, setOpened] = useState(facts.opening.type === "start");
  const lookAgain = useRef<ReturnType<typeof setTimeout>>(undefined);
  const nodes = useRef<Nodes>({
    body: null,
    mark: null,
    field: null,
    caret: null,
    tools: null,
    suggestions: null,
  });
  const giveUpOpening = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [refs] = useState(() => ({
    bodyRef: (node: unknown) => {
      nodes.current.body = node;
      clearTimeout(giveUpOpening.current);
      if (node !== null) {
        giveUpOpening.current = setTimeout(() => {
          setOpened(true);
        }, LONGEST_OPENING_MS);
      }
    },
    markRef: (node: unknown) => {
      nodes.current.mark = node;
    },
    fieldRef: (node: unknown) => {
      nodes.current.field = node;
    },
    caretRef: (node: unknown) => {
      nodes.current.caret = node;
    },
    toolsRef: (node: unknown) => {
      nodes.current.tools = node;
    },
    suggestionsRef: (node: unknown) => {
      nodes.current.suggestions = node;
    },
  }));
  const bar = useRef(BAR_SHOWN);
  const last = useRef<ScrollPosition>({ y: 0, viewportHeight: 0, contentHeight: 0 });
  const stillOpening = useRef(true);
  const caretBottom = useRef(0);
  const caretFollowed = useRef(false);
  const fieldHeightAtCaret = useRef<number | null>(null);
  const caretLineShown = useRef(true);
  const lastCovered = useRef(facts.coveredBelow);
  const fieldTop = useRef<number | null>(null);
  const passageCount = useRef(facts.passageCount);
  /** What the page keeps in view as it changes size, until the reader looks elsewhere. */
  const following = useRef<"end" | "suggestions" | null>(null);
  const focusedAt = useRef(0);
  const newestFacts = useRef(facts);
  const placed = useRef(false);
  const kept = useRef<PlaceInView | null>(null);
  const keepers = useRef(0);
  const uncover = useRef<ReturnType<typeof setTimeout>>(undefined);

  const lineHeight = (layout.kind === "phone" ? 32 : 36) * textScale;

  // A phone on its side has so little room above its keyboard that the bars would hide the line being
  // typed. The page bar is the one the writer can do without until they stop typing.
  const barMakesWay = (
    height: number,
    { fieldFocused: focused, toolsInPage, coveredBelow } = facts,
  ): boolean =>
    focused &&
    !toolsInPage &&
    height > 0 &&
    height - topRoom - coveredBelow < LEAST_LINES_TO_TYPE_IN * lineHeight;

  const topOf = (node: unknown): number | null => {
    const top = topWithin(node, nodes.current.body);

    return top === null ? null : top + topRoom;
  };

  const scrollTo = (y: number, animated: boolean): void => {
    scroller.scrollTo(y, animated && !still);
    if (opened) {
      // Where a jump went is where the reader's next scroll starts, even if it is not reported yet.
      last.current = { ...last.current, y: scroller.position().y };
    }
    bar.current = { hidden: false, edge: Math.max(0, y) };
    setBarHidden(false);
  };

  const openingTarget = (): number | null => {
    const { opening } = facts;
    const { viewportHeight, contentHeight } = scroller.position();
    if (viewportHeight === 0 || contentHeight === 0) {
      return null;
    }
    if (opening.type === "start") {
      return 0;
    }
    if (opening.type === "end") {
      return contentHeight - viewportHeight;
    }

    const lineTop = places.measure().get(opening.passageId)?.lineTop;
    const top =
      opening.type === "new"
        ? topOf(nodes.current.mark)
        : lineTop === undefined
          ? null
          : lineTop + topRoom;

    return top === null
      ? null
      : openingScroll({ top, barHeight: topRoom, viewportHeight, contentHeight });
  };

  const open = (): void => {
    const target = openingTarget();
    if (target === null) {
      return;
    }
    placed.current = true;
    const jumps = Math.abs(target - scroller.position().y) > 1;
    if (jumps) {
      scrollTo(target, false);
    }
    caretFollowed.current = isCaretInView();
    setFieldBelowScreen(!fieldFocused && isFieldBelow(scroller.position()));
    if (isWeb || !jumps) {
      setOpened(true);
    } else if (!opened && uncover.current === undefined) {
      uncover.current = setTimeout(() => {
        setOpened(true);
      }, LONGEST_JUMP_MS);
    }
  };

  /** Where to scroll to show the writer's line, or the end of a draft nobody is typing in. */
  const caretTarget = (
    now = facts,
    { scrolledTo = scroller.position().y, toFieldEnd = false } = {},
  ): number | null => {
    const { toolsInPage, draftIsEmpty, coveredBelow, fieldFocused: focused } = now;
    const top = topOf(nodes.current.field);
    if (top === null) {
      return null;
    }

    const fieldHeight = heightOf(nodes.current.field);
    // A tap moves the caret before the new line is reported, and the last report scrolls to the old one.
    const caretNow = heightOf(nodes.current.caret) || caretBottom.current;
    const caretLine = focused ? caretNow : fieldHeight;
    const bottom = Math.min(Math.max(caretLine, lineHeight), fieldHeight || Infinity);
    const { viewportHeight } = scroller.position();
    const covered = {
      top:
        layout.kind === "desk"
          ? DESK_TOP
          : barMakesWay(viewportHeight, now)
            ? facts.topInset
            : topRoom,
      bottom: toolsInPage ? 0 : coveredBelow,
    };
    const toolsTop = topOf(nodes.current.tools) ?? top + fieldHeight;
    const belowEnd = toolsInPage
      ? toolsTop - top - bottom + heightOf(nodes.current.tools) + TOOLS_ROOM
      : draftIsEmpty
        ? EMPTY_CARET_ROOM
        : CARET_ROOM + fieldHeight - bottom;
    // The field is two lines tall even when its draft is one.
    const caretAtEnd = bottom >= fieldHeight || fieldHeight <= 2 * lineHeight;
    const endFits = covered.top + 2 * lineHeight + belowEnd + covered.bottom <= viewportHeight;

    return caretScroll({
      caret: { top: top + bottom - lineHeight, bottom: top + bottom },
      scrolledTo,
      viewportHeight,
      covered,
      below: (caretAtEnd || toFieldEnd) && endFits ? belowEnd : CARET_ROOM,
    });
  };

  const isCaretInView = (scrolledTo = scroller.position().y): boolean =>
    topOf(nodes.current.field) !== null && caretTarget(facts, { scrolledTo }) === null;

  /** Any of the writer's line shows. Once the field has gone, whether it did just before. */
  const isCaretLineShown = (): boolean => {
    const top = topOf(nodes.current.field);
    if (top === null) {
      return caretLineShown.current;
    }

    const lineBottom = top + (heightOf(nodes.current.caret) || caretBottom.current);
    const { y, viewportHeight } = scroller.position();
    const covered = facts.toolsInPage ? 0 : facts.coveredBelow;

    return lineBottom > y && lineBottom - lineHeight < y + viewportHeight - covered;
  };

  const showCaret = (now = facts, toFieldEnd = false): void => {
    const target = caretTarget(now, { scrolledTo: scroller.headingTo(), toFieldEnd });
    if (target !== null) {
      scrollTo(target, !isWeb);
    }
  };

  /** The start of `passageId` if it can be seen, or else of the first passage that starts in view. */
  const placeInView = (passageId: string | null): PlaceInView | null => {
    const { y, viewportHeight } = scroller.position();
    const inView = [...places.measure()].filter(
      ([, { lineTop }]) => lineTop >= y && lineTop < y + viewportHeight,
    );
    const place = inView.find(([id]) => id === passageId) ?? inView[0];

    return place === undefined ? null : { passageId: place[0], below: place[1].lineTop - y };
  };

  const restorePlace = (): void => {
    const place = kept.current;
    const lineTop = place === null ? undefined : places.measure().get(place.passageId)?.lineTop;
    if (place !== null && lineTop !== undefined) {
      const y = lineTop - place.below;
      if (Math.abs(y - scroller.position().y) > 1) {
        scroller.scrollTo(y, false);
      }
    }
  };

  const resized = (): void => {
    const top = topOf(nodes.current.field);
    const arrived = facts.passageCount !== passageCount.current;
    passageCount.current = facts.passageCount;
    if (arrived && opened) {
      // A writer who scrolled up to reread while their passage was on its way is left there.
      following.current =
        facts.followsEnd && (!facts.justAdded || caretLineShown.current) ? "end" : null;
      stillOpening.current = false;
    }

    if (kept.current !== null) {
      restorePlace();
    } else if (following.current === "end") {
      goToEnd();
    } else if (following.current === "suggestions" && nodes.current.suggestions !== null) {
      showSuggestions();
    } else if (stillOpening.current && !fieldFocused) {
      open();
    } else if (fieldFocused) {
      if (arrived && top !== null && fieldTop.current !== null && caretFollowed.current) {
        scrollTo(scroller.position().y + top - fieldTop.current, false);
      }
      if (caretFollowed.current) {
        // A bar that grows must not cover the words below the line being typed. The bar and the
        // keyboard that come with the focus are not that: a line just tapped stays where it is.
        const isSettled = Date.now() - focusedAt.current > SETTLES_AFTER_FOCUS_MS;
        showCaret(facts, isSettled && facts.coveredBelow > lastCovered.current);
      }
    } else if (
      !arrived &&
      !facts.draftIsEmpty &&
      caretFollowed.current &&
      // iOS can report the keyboard before the focus that opened it.
      !facts.keyboardUp
    ) {
      showCaret();
    }
    fieldTop.current = top;
    lastCovered.current = facts.coveredBelow;
  };

  // Only a scroll that hides the line is the writer looking away: a line hidden by a field or a bar
  // that grew is still theirs, and a browser may scroll by itself before the page follows it.
  // With nobody typing no line is held for a writer, so the reader's scroll settles it.
  const noteCaretFollowed = (from: number): void => {
    if (isCaretInView()) {
      caretFollowed.current = true;
    } else if (!fieldFocused || isCaretInView(from)) {
      caretFollowed.current = false;
    }
  };

  const noteSuggestionsFollowed = (): void => {
    const top = topOf(nodes.current.suggestions);
    const { y, viewportHeight } = scroller.position();
    const shows =
      top !== null && top < y + viewportHeight && top + heightOf(nodes.current.suggestions) > y;
    following.current = shows ? "suggestions" : null;
  };

  const scrolled = (position: ScrollPosition, from: number): void => {
    if (scroller.isScrollingItself() || !opened) {
      // Some browsers hold a place of their own, on top of the one just restored.
      restorePlace();
      return;
    }

    stillOpening.current = false;
    placed.current = true;
    if (following.current === "end") {
      following.current = null;
    }
    // A store app also scrolls the page by itself, as the keyboard and the field grow.
    if (!fieldFocused || isWeb || scroller.isInHand()) {
      noteCaretFollowed(from);
      noteSuggestionsFollowed();
    }
    // A store app can report the page's own jump so late that it looks like the reader's.
    if (kept.current !== null && (isWeb || scroller.isInHand())) {
      kept.current = placeInView(kept.current.passageId);
    }
    if (facts.keepsBar || fieldFocused || layout.kind === "desk") {
      bar.current = { hidden: false, edge: position.y };
    } else {
      bar.current = afterScroll(bar.current, position);
    }
    setBarHidden(bar.current.hidden);
  };

  const isFieldBelow = ({ y, viewportHeight }: ScrollPosition): boolean => {
    const bottom = y + viewportHeight;
    if (layout.kind === "phone") {
      const top = topOf(nodes.current.field);

      return top !== null && top > bottom - (isWeb || layout.narrowPhone ? 96 : 120);
    }
    const tools = topOf(nodes.current.tools);

    return tools !== null && tools + TOOLS_HEIGHT > bottom - (layout.kind === "desk" ? 0 : 20);
  };

  function showSuggestions(): void {
    const { y, viewportHeight } = scroller.position();
    const field = topOf(nodes.current.field);
    const suggestions = topOf(nodes.current.suggestions);
    if (field !== null && suggestions !== null) {
      const end = suggestions + heightOf(nodes.current.suggestions) + SUGGESTIONS_ROOM;
      const showsEnd = end - viewportHeight;
      const showsStart = suggestions - topRoom;
      const showsDraft = field - topRoom - DRAFT_ROOM;
      const isInView = y >= showsEnd && y <= showsStart;
      const target = isInView
        ? y
        : Math.min(Math.max(showsEnd, Math.min(y, showsDraft)), showsStart);
      if (Math.abs(target - y) > 1) {
        scrollTo(target, true);
      }
    }
  }

  function goToEnd(): void {
    const { viewportHeight, contentHeight } = scroller.position();
    scrollTo(contentHeight - viewportHeight, true);
  }

  return {
    scroller,
    ...refs,
    barHidden: barHidden || barMakesWay(shownHeight),
    fieldBelowScreen,
    endInView,
    opened,
    moved: (position) => {
      newestFacts.current = facts;
      const before = last.current;
      last.current = position;
      if (
        position.contentHeight !== before.contentHeight ||
        position.viewportHeight !== before.viewportHeight
      ) {
        resized();
      } else if (position.y !== before.y && uncover.current !== undefined && !opened) {
        setOpened(true);
      } else if (position.y !== before.y) {
        scrolled(position, before.y);
      }

      caretLineShown.current = isCaretLineShown();
      const now = scroller.position();
      setShownHeight(now.viewportHeight);
      setFieldBelowScreen(!fieldFocused && isFieldBelow(now));
      setEndInView(now.y + now.viewportHeight > now.contentHeight - NEAR_END);
    },
    linesPlaced: () => {
      if (stillOpening.current && !fieldFocused) {
        open();
      }
    },
    caretLineAt: (bottom) => {
      const moves = caretBottom.current !== bottom;
      const fieldHeight = heightOf(nodes.current.field);
      const grew =
        fieldHeightAtCaret.current !== null && fieldHeight !== fieldHeightAtCaret.current;
      caretBottom.current = bottom;
      fieldHeightAtCaret.current = fieldHeight;
      // A slow phone can report a new line after the writer has scrolled up to reread.
      const isLate = grew && !caretFollowed.current && !isCaretInView();
      if (moves && fieldFocused && !isLate) {
        caretFollowed.current = true;
        showCaret();
      }
    },
    followCaret: (afterMs) => {
      stillOpening.current = false;
      following.current = null;
      caretFollowed.current = true;
      newestFacts.current = facts;
      if (!fieldFocused) {
        focusedAt.current = Date.now();
      }
      setTimeout(() => {
        // The field has just taken focus, which the newest facts may not say yet.
        showCaret({ ...newestFacts.current, fieldFocused: true });
      }, afterMs);
      clearTimeout(lookAgain.current);
      if (isWeb && fieldFocused) {
        scroller.letGo();
        lookAgain.current = setTimeout(() => {
          if (!scroller.isInHand()) {
            caretFollowed.current = true;
            showCaret({ ...newestFacts.current, fieldFocused: true });
          }
        }, afterMs + BROWSER_SCROLL_MS);
      }
    },
    keyPressed: () => {
      clearTimeout(lookAgain.current);
    },
    leaveCaret: () => {
      clearTimeout(lookAgain.current);
      const unfocused = { ...facts, fieldFocused: false };
      caretFollowed.current = caretTarget(unfocused, { scrolledTo: scroller.headingTo() }) === null;
    },
    goToPassage: (passageId, animated) => {
      const lineTop = places.measure().get(passageId)?.lineTop;
      if (lineTop !== undefined) {
        stillOpening.current = false;
        following.current = null;
        scrollTo(lineTop + topRoom - scroller.position().viewportHeight * LANDS_AT, animated);
      }
    },
    goToStart: () => {
      stillOpening.current = false;
      following.current = null;
      scrollTo(0, true);
    },
    goToEnd: () => {
      stillOpening.current = false;
      following.current = "end";
      goToEnd();
    },
    showBar: () => {
      bar.current = { hidden: false, edge: scroller.position().y };
      setBarHidden(false);
    },
    goToSuggestions: () => {
      stillOpening.current = false;
      following.current = "suggestions";
      showSuggestions();
    },
    withoutMoving: (change) => {
      const before = heightOf(nodes.current.body);
      updateThen(change, () => {
        const grownBy = heightOf(nodes.current.body) - before;
        if (grownBy !== 0) {
          scroller.scrollTo(scroller.position().y + grownBy, false);
        }
      });
    },
    keepPlaceDuring: async (request, passageId) => {
      keepers.current += 1;
      if (!fieldFocused) {
        kept.current = placeInView(passageId);
      }
      const stopRestoring = places.subscribe(restorePlace);
      const answer = await request;
      setTimeout(() => {
        stopRestoring();
        keepers.current -= 1;
        if (keepers.current === 0) {
          kept.current = null;
        }
      }, TEXT_SETTLES_MS);

      return answer;
    },
    isPlaced: () => placed.current,
    range: () => {
      const { y, viewportHeight } = scroller.position();

      return { top: y - topRoom, bottom: y - topRoom + viewportHeight };
    },
  };
}
