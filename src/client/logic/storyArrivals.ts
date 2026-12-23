import type { StoryView } from "../../shared/api";
import { isMyTurn, myUserId } from "./storyRules";
import { isolated } from "./turnSummary";

export interface StoryArrivals {
  firstNewPassageId: string | null;
  fresh: readonly string[];
  offScreen: { passageId: string; text: string } | null;
  justAdded: boolean;
  announcement: string;
}

export function openingArrivals(firstNewPassageId: string | null): StoryArrivals {
  return { firstNewPassageId, fresh: [], offScreen: null, justAdded: false, announcement: "" };
}

export function arrivalsAfter(
  arrivals: StoryArrivals,
  change: { before: StoryView; after: StoryView; endInView: boolean },
): StoryArrivals {
  const { before, after, endInView } = change;
  const known = new Set(before.passages.map(({ id }) => id));
  const added = after.passages.filter(({ id }) => !known.has(id));
  const last = added.at(-1);
  if (last === undefined) {
    return before.turn.version === after.turn.version
      ? arrivals
      : { ...arrivals, justAdded: false };
  }

  const fresh = added.map(({ id }) => id);
  if (last.authorId === myUserId(after)) {
    return {
      firstNewPassageId: null,
      fresh,
      offScreen: null,
      justAdded: true,
      announcement: "Added.",
    };
  }

  const text = `${isolated(last.authorName)} added a passage${isMyTurn(after) ? ". It’s your turn" : ""}`;

  return {
    firstNewPassageId: arrivals.firstNewPassageId ?? (endInView ? null : (added[0]?.id ?? null)),
    fresh,
    offScreen: endInView ? null : { passageId: last.id, text },
    justAdded: false,
    announcement: text,
  };
}

/** What a screen reader hears once the passages are on the page, or null when none arrived. */
export function arrivalsHeard(arrivals: StoryArrivals, headline: string): string | null {
  const { announcement, offScreen } = arrivals;
  if (announcement === "") {
    return null;
  }

  return offScreen === null
    ? `${announcement.replace(/\.? ?It’s your turn$|\.$/, "")}. ${headline}.`
    : announcement;
}
