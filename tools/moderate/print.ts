import type { OpenReport } from "../../src/shared/moderationApi.ts";
import { REPORT_REASON_LABELS } from "../../src/shared/reports.ts";
import { quoted } from "../../src/worker/moderation/quoted.ts";

/** One report as the terminal shows it, with the reported text quoted. */
export function formatReport(report: OpenReport): string {
  return (
    [
      `Report ${report.id}`,
      `  ${REPORT_REASON_LABELS[report.reason]}, reported ${new Date(report.createdAt).toISOString()}`,
      `  Story ${report.storyId}`,
      ...("passageId" in report
        ? [
            `  Passage ${report.passageId}, written ${new Date(report.passageCreatedAt).toISOString()}`,
            `  Author ${report.authorId}`,
          ]
        : ["  A suggestion, as the reporter’s app sent it: it can’t be verified"]),
      `  Reporter ${report.reporterId}`,
      ...quoted("passageId" in report ? report.text : report.suggestionText).map(
        (line) => `  ${line}`,
      ),
    ]
      // Nothing printed may move the cursor, recolour the terminal or reorder a line.
      .map((line) => line.replaceAll(/[\p{Cc}\p{Bidi_Control}]/gu, ""))
      .join("\n")
  );
}
