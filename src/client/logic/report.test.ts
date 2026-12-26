import { describe, expect, it } from "vitest";

import type { ApiFailure } from "../api/api";
import type { PlainErrorCode } from "../../shared/api";
import { REPORT_NOT_SENT, REPORT_PASSAGE_GONE, reportFailure } from "./report";

const rejected = (code: PlainErrorCode): ApiFailure => ({ type: "rejected", status: 400, code });

describe("reportFailure", () => {
  it.each([
    {
      title: "a passage that is no longer there",
      failure: rejected("not_found"),
      message: REPORT_PASSAGE_GONE,
      refetch: true,
    },
    {
      title: "a story the reader has been taken out of",
      failure: rejected("not_participant"),
      message: "Couldn’t send your report. Try again.",
      refetch: true,
    },
    {
      title: "too many reports of suggestions",
      failure: rejected("too_many_reports"),
      message: "You’ve sent all the reports of suggestions you can this hour. Try again later.",
      refetch: false,
    },
    {
      title: "no connection",
      failure: { type: "network" } as const,
      message: REPORT_NOT_SENT,
      refetch: false,
    },
    {
      title: "a session that has ended",
      failure: rejected("invalid_session_token"),
      message: "Couldn’t check that you’re signed in. Try again.",
      refetch: true,
    },
  ])("says what happened for $title", ({ failure, message, refetch }) => {
    expect(reportFailure(failure)).toEqual({ message, refetch });
  });
});
