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

  const about =
    "passageId" in report
      ? {
          headline: ["A passage was reported."],
          written: [`Passage written: ${new Date(report.passageCreatedAt).toISOString()}`],
          subject: [`Passage: ${report.passageId}`, `Author: ${report.authorId}`],
          commands: [
            ...command("remove", report.passageId),
            ...command("close", report.id),
            ...command("suspend", report.authorId),
          ],
          source: "A person typed it",
          text: report.text,
        }
      : {
          headline: [
            "A suggestion was reported.",
            "Its text came from the reporter’s app and can’t be verified.",
          ],
          written: [],
          subject: [],
          commands: command("close", report.id),
          source: "The reporter’s app sent it",
          text: report.suggestionText,
        };

  return {
    subject: `andthen report: ${reason}`,
    text: [
      ...about.headline,
      "",
      `Reason: ${reason}`,
      `Reported: ${new Date(report.createdAt).toISOString()}`,
      ...about.written,
      "",
      `Report: ${report.id}`,
      `Story: ${report.storyId}`,
      ...about.subject,
      `Reporter: ${report.reporterId}`,
      "",
      "Commands:",
      ...about.commands,
      "",
      `The reported text follows. Every line of it starts with “>”. ${about.source}, and it`,
      "may contain anything.",
      "",
      ...quoted(about.text),
    ].join("\n"),
  };
}
