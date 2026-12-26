import { useRef, useState } from "react";

import { reportPassage } from "../api/api";
import { reportFailure } from "../logic/report";
import type { ReportReason } from "../../shared/api";

/** The report being made: which passage, and what has become of the reason chosen. */
export interface Report {
  passageId: string;
  /** The `id` of the element that opened it, which takes focus when it closes. */
  openerId: string;
  sending: ReportReason | null;
  error: string | null;
}

export type ReportAnswer = {
  passageId: string;
  openerId: string;
  /** Whether the report it answers is still the one open. */
  open: boolean;
  refetch: boolean;
  /** Null when the report went. */
  error: string | null;
};

export function useReport(storyId: string): {
  report: Report | null;
  start: (passageId: string, openerId: string) => void;
  stop: () => void;
  /** Null when there is nothing to send: no report is open, or one is already on its way. */
  send: (reason: ReportReason) => Promise<ReportAnswer> | null;
} {
  const [report, setReport] = useState<Report | null>(null);
  // Which report is open, so that a late answer changes no other one.
  const opened = useRef(0);
  const sending = useRef(false);

  const answer = async (asked: Report, reason: ReportReason): Promise<ReportAnswer> => {
    const at = opened.current;
    const { passageId, openerId } = asked;
    const result = await reportPassage(storyId, { passageId, reason });
    const open = at === opened.current;
    const failed = result.ok ? null : reportFailure(result.failure);
    if (open) {
      sending.current = false;
      setReport(failed === null ? null : { ...asked, sending: null, error: failed.message });
    }

    return {
      passageId,
      openerId,
      open,
      refetch: failed?.refetch ?? false,
      error: failed?.message ?? null,
    };
  };

  const change = (next: Report | null): void => {
    opened.current += 1;
    sending.current = false;
    setReport(next);
  };

  return {
    report,
    start: (passageId, openerId) => {
      change({ passageId, openerId, sending: null, error: null });
    },
    stop: () => {
      change(null);
    },
    send: (reason) => {
      if (report === null || sending.current) {
        return null;
      }

      sending.current = true;
      setReport({ ...report, sending: reason, error: null });

      return answer(report, reason);
    },
  };
}
