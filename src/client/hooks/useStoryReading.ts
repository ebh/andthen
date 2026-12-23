import { useRef, useState } from "react";

import type { ScrollPosition } from "../logic/barHiding";
import { isFurther, lastPassageReached } from "../logic/lastPassageReached";
import type { PassagePlace } from "../logic/marginPlaces";
import { arrivalsAfter, arrivalsHeard, openingArrivals } from "../logic/storyArrivals";
import type { StoryArrivals } from "../logic/storyArrivals";
import { firstNewPassageId, openingPlace } from "../logic/storyOpening";
import { announce } from "../platform/platformAnnounce";
import { lastReadPassage } from "../services/lastReadPassage";
import type { StoryView } from "../../shared/api";
import { useStoryScroll, type StoryScroll, type StoryScrollFacts } from "./useStoryScroll";

export interface StoryReading {
  scroll: StoryScroll;
  arrivals: StoryArrivals;
  /** Goes up each time the fresh passages light up. */
  flashCount: number;
  /** Changes when passages arrive and when the story is uncovered: `placed` is due after each. */
  placedKey: string;
  placed: () => void;
  moved: (position: ScrollPosition) => PassagesOnScreen;
  goToArrived: () => void;
}

export interface PassagesOnScreen {
  places: ReadonlyMap<string, PassagePlace>;
  top: number;
  bottom: number;
}

interface ReadingFacts extends Omit<
  StoryScrollFacts,
  "opening" | "passageCount" | "followsEnd" | "justAdded" | "keepsBar"
> {
  storyId: string;
  view: StoryView;
  headline: string;
  /** Whether something the reader opened hides the story. */
  storyCovered: boolean;
  /** Whether the app shows this screen, and not one above it. */
  inFront: boolean;
  onOwnPassageAdded: () => void;
  focusEnd: () => void;
}

const ARRIVAL_ROOM = 90;

export function useStoryReading(facts: ReadingFacts): StoryReading {
  const { storyId, view, places, storyCovered, inFront } = facts;
  const [opening] = useState(() => openingPlace(view));
  const [arrivals, setArrivals] = useState(() => openingArrivals(firstNewPassageId(view)));
  const [flashCount, setFlashCount] = useState(0);
  const [viewSeen, setViewSeen] = useState(view);
  const readTo = useRef(view.lastReadPassageId);
  const passagesAnnounced = useRef(view.passages.length);
  const hidden = storyCovered || !inFront;

  const scroll = useStoryScroll({
    ...facts,
    opening,
    passageCount: view.passages.length,
    followsEnd: arrivals.justAdded || (arrivals.offScreen === null && !facts.fieldFocused),
    justAdded: arrivals.justAdded,
    keepsBar: storyCovered,
  });

  if (viewSeen !== view) {
    setViewSeen(view);
    const next = arrivalsAfter(arrivals, {
      before: viewSeen,
      after: view,
      endInView: scroll.endInView,
    });
    if (next !== arrivals) {
      setArrivals(next);
    }
    if (next.fresh !== arrivals.fresh) {
      setFlashCount(flashCount + 1);
    }
    if (next.justAdded && !arrivals.justAdded) {
      facts.onOwnPassageAdded();
    }
  }

  const announceArrival = (): void => {
    if (passagesAnnounced.current === view.passages.length) {
      return;
    }

    passagesAnnounced.current = view.passages.length;
    const heard = arrivalsHeard(arrivals, facts.headline);
    if (heard !== null) {
      announce(heard);
    }
    if (arrivals.justAdded) {
      facts.focusEnd();
    }
  };

  const noteReached = (measured = places.measure()): void => {
    if (hidden || !scroll.isPlaced()) {
      return;
    }

    const covered = facts.toolsInPage ? 0 : facts.coveredBelow;
    const reached = lastPassageReached(view.passages, measured, scroll.range().bottom - covered);
    if (reached !== null && isFurther(view.passages, reached, readTo.current)) {
      readTo.current = reached;
      lastReadPassage.reach(
        storyId,
        reached,
        view.passages.map(({ id }) => id),
      );
    }
  };

  return {
    scroll,
    arrivals,
    flashCount,
    placedKey: `${view.passages.at(-1)?.id ?? ""} ${hidden ? "hidden" : "shown"}`,
    placed: () => {
      announceArrival();
      noteReached();
    },
    moved: (position) => {
      scroll.moved(position);

      const measured = places.measure();
      const range = scroll.range();
      const last = view.passages.at(-1);
      const lastTop = last === undefined ? undefined : measured.get(last.id)?.lineTop;
      if (
        arrivals.offScreen !== null &&
        lastTop !== undefined &&
        lastTop < range.bottom - ARRIVAL_ROOM
      ) {
        setArrivals({ ...arrivals, offScreen: null });
      }
      noteReached(measured);

      return { places: measured, ...range };
    },
    goToArrived: () => {
      if (arrivals.offScreen !== null) {
        scroll.goToPassage(arrivals.offScreen.passageId, true);
        setArrivals({ ...arrivals, offScreen: null });
        setFlashCount(flashCount + 1);
      }
    },
  };
}
