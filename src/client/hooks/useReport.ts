import { useRef, useState } from "react";

import { createReport } from "../api/api";
import { reportFailure } from "../logic/report";
import type { ReportReason } from "../../shared/api";

/** What a report is about, as the request names it. */
type ReportSubject = { passageId: string } | { suggestionText: string };

interface ReportProgress {
  /** The `id` of the element that opened it, which takes focus when it closes. */
  openerId: string;
  sending: ReportReason | null;
  error: string | null;
}

/** The report being made: what it is about, and what has become of the reason chosen. */
export type Report = { passageId: string } & ReportProgress;

export type SuggestionReport = { suggestionText: string } & ReportProgress;

interface Outcome {
  openerId: string;
  /** Whether the report it answers is still the one open. */
  open: boolean;
  refetch: boolean;
  /** Null when the report went. */
  error: string | null;
}

export type ReportAnswer = { passageId: string } & Outcome;

export type SuggestionReportAnswer = { suggestionText: string } & Outcome;

interface ReportControl<Subject> {
  report: (Subject & ReportProgress) | null;
  stop: () => void;
  /** Null when there is nothing to send: no report is open, or one is already on its way. */
  send: (reason: ReportReason) => Promise<Subject & Outcome> | null;
}

export function useReport(storyId: string): ReportControl<{ passageId: string }> & {
  start: (passageId: string, openerId: string) => void;
} {
  const { open, stopIf: _, ...control } = useReportOf<{ passageId: string }>(storyId);

  return {
    ...control,
    start: (passageId, openerId) => {
      open({ passageId }, openerId);
    },
  };
}

export function useSuggestionReport(storyId: string): ReportControl<{ suggestionText: string }> & {
  start: (suggestionText: string, openerId: string) => void;
  /** Closes the report of this text, if one is open, and says whether it did. */
  stopIfAbout: (suggestionText: string) => boolean;
} {
  const { open, stopIf, ...control } = useReportOf<{ suggestionText: string }>(storyId);

  return {
    ...control,
    stopIfAbout: (suggestionText) => stopIf((subject) => subject.suggestionText === suggestionText),
    start: (suggestionText, openerId) => {
      open({ suggestionText }, openerId);
    },
  };
}

function useReportOf<Subject extends ReportSubject>(
  storyId: string,
): ReportControl<Subject> & {
  open: (subject: Subject, openerId: string) => void;
  stopIf: (isAbout: (subject: Subject) => boolean) => boolean;
} {
  const [current, setCurrent] = useState<{ subject: Subject; progress: ReportProgress } | null>(
    null,
  );
  // Which report is open, so that a late answer changes no other one.
  const opened = useRef(0);
  const sending = useRef(false);
  // What the open report is about, for an answer that arrives after a later render.
  const openSubject = useRef<Subject | null>(null);

  const answer = async (
    { subject, progress }: { subject: Subject; progress: ReportProgress },
    reason: ReportReason,
  ): Promise<Subject & Outcome> => {
    const at = opened.current;
    const { openerId } = progress;
    const result = await createReport(storyId, { ...subject, reason });
    const open = at === opened.current;
    const failed = result.ok ? null : reportFailure(result.failure);
    if (open) {
      sending.current = false;
      if (failed === null) {
        openSubject.current = null;
      }
      setCurrent(
        failed === null
          ? null
          : { subject, progress: { openerId, sending: null, error: failed.message } },
      );
    }

    return {
      ...subject,
      openerId,
      open,
      refetch: failed?.refetch ?? false,
      error: failed?.message ?? null,
    };
  };

  const change = (next: { subject: Subject; progress: ReportProgress } | null): void => {
    opened.current += 1;
    sending.current = false;
    openSubject.current = next?.subject ?? null;
    setCurrent(next);
  };

  return {
    report: current === null ? null : { ...current.subject, ...current.progress },
    open: (subject, openerId) => {
      change({ subject, progress: { openerId, sending: null, error: null } });
    },
    stop: () => {
      change(null);
    },
    stopIf: (isAbout) => {
      const stops = openSubject.current !== null && isAbout(openSubject.current);
      if (stops) {
        change(null);
      }

      return stops;
    },
    send: (reason) => {
      if (current === null || sending.current) {
        return null;
      }

      sending.current = true;
      setCurrent({ ...current, progress: { ...current.progress, sending: reason, error: null } });

      return answer(current, reason);
    },
  };
}
