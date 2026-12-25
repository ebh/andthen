import { REPORT_REASON_LABELS } from "../../shared/reports";
import type { ReportDetailsRow } from "../db/rows";
import { isRecordId } from "../ids";

/** A plain-text email about one report. */
export interface ReportEmail {
  subject: string;
  text: string;
}

/** Short enough that a mail app is unlikely to wrap a quoted line into one with no `>` before it. */
const QUOTE_WIDTH = 40;

const LINE_BREAK = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/u;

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

// A line that fits, else up to its last space that does, else a word cut to the width.
const QUOTE_PIECE = new RegExp(
  `.{1,${QUOTE_WIDTH.toString()}}$|.{0,${(QUOTE_WIDTH - 1).toString()}} |.{${QUOTE_WIDTH.toString()}}`,
  "gu",
);

// Control and direction-changing characters are dropped, and runs of space become one, so padding
// can't push words onto a line of their own.
function quoted(text: string): string[] {
  return text.split(LINE_BREAK).flatMap((line) => {
    const clean = line.replaceAll(/\s+/gu, " ").replaceAll(/[\p{Cc}\p{Bidi_Control}]/gu, "");

    return (clean.match(QUOTE_PIECE) ?? [""]).map((piece) => `> ${piece}`);
  });
}
