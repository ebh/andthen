import { useState } from "react";
import type { TamaguiElement } from "tamagui";

import { myUserId, turnAfterSkipping, turnHolder } from "../../client/logic/storyRules";
import { isolated } from "../../client/logic/turnSummary";
import type { StoryView } from "../../shared/api";
import { Question } from "../shell/Question";

interface SkipDialogProps {
  open: boolean;
  view: StoryView;
  returnFocusTo: () => TamaguiElement | null;
  onSkip: () => void;
  onCancel: () => void;
}

interface SkipWords {
  title: string;
  description: string;
}

/** Stays on the page once nobody can be skipped, because closing it is what gives focus back. */
export function SkipDialog({ open, view, returnFocusTo, onSkip, onCancel }: SkipDialogProps) {
  const words = skipWords(view);
  const [lastWords, setLastWords] = useState(words);
  if (words !== null && words.description !== lastWords?.description) {
    setLastWords(words);
  }
  const shown = words ?? lastWords;
  if (shown === null) {
    return null;
  }

  return (
    <Question
      open={open && words !== null}
      {...shown}
      agree="Skip turn"
      destructive={false}
      returnFocusTo={returnFocusTo}
      onAgree={onSkip}
      onCancel={onCancel}
    />
  );
}

function skipWords(view: StoryView): SkipWords | null {
  const holder = turnHolder(view);
  const next = turnAfterSkipping(view);
  if (holder === null || next === null) {
    return null;
  }

  const skipped = isolated(holder.displayName);
  const nextName = next.userId === myUserId(view) ? "you" : isolated(next.displayName);

  return {
    title: `Skip ${skipped}’s turn?`,
    description: `The turn passes to ${nextName}. ${skipped} can write when their next turn comes round.`,
  };
}
