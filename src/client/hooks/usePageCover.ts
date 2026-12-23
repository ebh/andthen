import { useState } from "react";

import {
  NOTHING_OVER,
  coverAfterCancel,
  coverStillOpen,
  panelShown,
  type OpenPanel,
  type PageCover,
} from "../logic/pageCover";
import type { StoryLayout } from "../logic/storyLayout";

export interface PageCoverControl {
  panel: OpenPanel | null;
  question: Extract<PageCover, { type: "skip" | "leave" }> | null;
  /** Whether it hides the story. A desk's column beside the story does not. */
  coversStory: boolean;
  open: (panel: Exclude<OpenPanel, "suggestions">) => void;
  askToSkip: () => void;
  askToLeave: () => void;
  cancelQuestion: () => void;
  close: () => void;
}

interface CoveredPage {
  layout: StoryLayout;
  turnVersion: number;
  suggesting: boolean;
}

export function usePageCover({ layout, turnVersion, suggesting }: CoveredPage): PageCoverControl {
  const desk = layout.kind === "desk";
  const [opened, setOpened] = useState<PageCover>(NOTHING_OVER);
  const cover = coverStillOpen(opened, { desk, turnVersion });
  if (cover !== opened) {
    setOpened(cover);
  }

  const panel = panelShown(cover, { phone: layout.kind === "phone", suggesting });
  const from = panel === "suggestions" ? null : panel;
  const question = cover.type === "skip" || cover.type === "leave" ? cover : null;

  return {
    panel,
    question,
    coversStory: question !== null || (panel !== null && !(desk && layout.panel !== "over")),
    open: (next) => {
      setOpened({ type: "panel", panel: next });
    },
    askToSkip: () => {
      setOpened({ type: "skip", from, turnVersion });
    },
    askToLeave: () => {
      setOpened({ type: "leave", from });
    },
    cancelQuestion: () => {
      setOpened(coverAfterCancel(cover, desk));
    },
    close: () => {
      setOpened(NOTHING_OVER);
    },
  };
}
