import { useState } from "react";

import { rejoinStory } from "../api/api";
import { joinOutcome } from "../logic/joinOutcome";
import { describeFailure } from "../logic/messages";
import { MAX_PARTICIPANTS } from "../../shared/validation";

interface RejoinControl {
  rejoin: () => void;
  rejoining: boolean;
  error: string | null;
  full: boolean;
}

export function useRejoin(storyId: string, onRejoined: () => void): RejoinControl {
  const [error, setError] = useState<string | null>(null);
  const [rejoining, setRejoining] = useState(false);
  const [full, setFull] = useState(false);

  const rejoin = (): void => {
    if (rejoining) {
      return;
    }

    setRejoining(true);
    setError(null);
    void (async () => {
      const result = await rejoinStory(storyId);
      setRejoining(false);
      const outcome = joinOutcome(result);
      if (outcome.type !== "failed") {
        onRejoined();
        return;
      }

      setFull(!outcome.canRetry);
      setError(describeFailure(outcome.failure, FAILURE_MESSAGES));
    })();
  };

  return { rejoin, rejoining, error, full };
}

const FAILURE_MESSAGES = {
  story_full: `This story is full (${MAX_PARTICIPANTS.toString()} writers), so you can’t rejoin it.`,
  stale_turn: "The story just changed. Try again.",
};
