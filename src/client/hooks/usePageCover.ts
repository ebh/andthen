import { useState } from "react";

import {
  NOTHING_OVER,
  coverAfterCancel,
  coverAfterReport,
  coverStillOpen,
  panelShown,
  type OpenPanel,
  type PageCover,
} from "../logic/pageCover";
import type { StoryLayout } from "../logic/storyLayout";

export interface PageCoverControl {
  panel: OpenPanel | null;
  question: Extract<PageCover, { type: "skip" | "leave" }> | null;
  reporting: boolean;
  /** Whether it hides the story. A desk's column beside the story does not. */
  coversStory: boolean;
  open: (panel: Exclude<OpenPanel, "suggestions">) => void;
  askToSkip: () => void;
  askToLeave: () => void;
  cancelQuestion: () => void;
  askToReport: () => void;
  /** Takes away a report's panel, and nothing else that may be open by now. */
  closeReport: () => void;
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

  const panel = panelShown(cover, { phone: layout.kind === "phone", suggesting, desk });
  const from = panel === "suggestions" ? null : panel;
  const question = cover.type === "skip" || cover.type === "leave" ? cover : null;
  const reporting = cover.type === "report";

  return {
    panel,
    question,
    reporting,
    coversStory:
      reporting || question !== null || (panel !== null && !(desk && layout.panel !== "over")),
    open: (next) => {
      setOpened({ type: "panel", panel: next });
    },
    askToSkip: () => {
      setOpened({ type: "skip", from, turnVersion });
    },
    askToLeave: () => {
      setOpened({ type: "leave", from });
    },
    askToReport: () => {
      setOpened({ type: "report", from });
    },
    closeReport: () => {
      setOpened(coverAfterReport);
    },
    cancelQuestion: () => {
      setOpened(coverAfterCancel(cover, desk));
    },
    close: () => {
      setOpened(NOTHING_OVER);
    },
  };
}
