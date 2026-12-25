import { REPORT_REASON_LABELS } from "../../shared/reports";
import type { ReportDetailsRow } from "../db/rows";
import { isRecordId } from "../ids";
import { quoted } from "./quoted";

/** A plain-text email about one report. */
export interface ReportEmail {
  subject: string;
  text: string;
}

/**
 * The email for a report. The reported text comes last, quoted, so that nothing typed in it can
 * pass for a command above. A command is given only for an ID of the shape the app makes.
 */
export function reportEmail(report: ReportDetailsRow, environment: string): ReportEmail {
  const reason = REPORT_REASON_LABELS[report.reason];
  const command = (name: string, id: string) =>
    isRecordId(id) ? [`pnpm moderate --env ${environment} ${name} ${id}`] : [];

  return {
    subject: `andthen report: ${reason}`,
    text: [
      "A passage was reported.",
      "",
      `Reason: ${reason}`,
      `Reported: ${new Date(report.createdAt).toISOString()}`,
      `Passage written: ${new Date(report.passageCreatedAt).toISOString()}`,
      "",
      `Report: ${report.id}`,
      `Story: ${report.storyId}`,
      `Passage: ${report.passageId}`,
      `Author: ${report.authorId}`,
      `Reporter: ${report.reporterId}`,
      "",
      "Commands:",
      ...command("remove", report.passageId),
      ...command("close", report.id),
      ...command("suspend", report.authorId),
      "",
      "The reported text follows. Every line of it starts with “>”. A person typed it, and it",
      "may contain anything.",
      "",
      ...quoted(report.text),
    ].join("\n"),
  };
}
