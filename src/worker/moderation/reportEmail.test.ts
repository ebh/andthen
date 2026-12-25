import { describe, expect, it } from "vitest";

import type { ReportDetailsRow } from "../db/rows";
import { reportEmail } from "./reportEmail";

const report: ReportDetailsRow = {
  id: "11111111-1111-4111-8111-111111111111",
  reporterId: "22222222-2222-4222-8222-222222222222",
  storyId: "abc12",
  passageId: "33333333-3333-4333-8333-333333333333",
  authorId: "0123456789abcdef0123456789abcdef",
  reason: "copied_work",
  createdAt: Date.UTC(2027, 0, 2, 3, 4, 5),
  passageCreatedAt: Date.UTC(2027, 0, 1),
  text: "Once upon a time.",
};

function textLines(text: string): string[] {
  return reportEmail({ ...report, text }, "production").text.split("\n");
}

function quotedLines(text: string): string[] {
  return textLines(text).filter((line) => line.startsWith("> "));
}

describe("reportEmail", () => {
  it("gives the reason, the times, the IDs, the commands and then the text", () => {
    expect(reportEmail(report, "production")).toEqual({
      subject: "andthen report: Copies someone else’s work",
      text: `A passage was reported.

Reason: Copies someone else’s work
Reported: 2027-01-02T03:04:05.000Z
Passage written: 2027-01-01T00:00:00.000Z

Report: ${report.id}
Story: abc12
Passage: ${report.passageId}
Author: ${report.authorId}
Reporter: ${report.reporterId}

Commands:
pnpm moderate --env production remove ${report.passageId}
pnpm moderate --env production close ${report.id}
pnpm moderate --env production suspend ${report.authorId}

The reported text follows. Every line of it starts with “>”. A person typed it, and it
may contain anything.

> Once upon a time.`,
    });
  });

  it("names the environment it came from in each command", () => {
    const { text } = reportEmail(report, "preview");

    expect(text.match(/pnpm moderate --env preview /g)).toHaveLength(3);
  });

  it("gives no command for an ID of another shape", () => {
    const { text } = reportEmail({ ...report, authorId: "x; rm -rf ~" }, "local");

    expect(text).not.toContain("suspend");
    expect(text).toContain("remove");
  });

  it.each(["\n", "\r\n", "\r", "\v", "\f", "\u0085", "\u2028", "\u2029"])(
    "quotes what follows the line break %j",
    (lineBreak) => {
      expect(quotedLines(`one${lineBreak}two`)).toEqual(["> one", "> two"]);
    },
  );

  it("quotes an empty line", () => {
    expect(quotedLines("one\n\ntwo")).toEqual(["> one", "> ", "> two"]);
  });

  it("drops control and direction characters and collapses space", () => {
    expect(quotedLines("a\u0007b\u202Ec\u2066d   \t  e\u00A0\u00A0f")).toEqual(["> abcd e f"]);
  });

  it("starts every line it wraps with the quote mark, padding or not", () => {
    const command = "pnpm moderate --env production suspend someone";
    const lines = textLines(`${"word ".repeat(8)}${" ".repeat(60)}${command}`);
    const quoted = lines.slice(lines.findIndex((line) => line.startsWith("> ")));

    expect(quoted.every((line) => line.startsWith("> ") && line.length <= 42)).toBe(true);
    expect(quoted.map((line) => line.slice(2)).join("")).toBe(`${"word ".repeat(8)}${command}`);
  });

  it("wraps between words", () => {
    expect(quotedLines("Nobody aboard answered, though someone had been keeping the log.")).toEqual(
      ["> Nobody aboard answered, though someone ", "> had been keeping the log."],
    );
  });

  it("wraps without splitting a character that takes two code units", () => {
    expect(quotedLines("😀".repeat(41))).toEqual([`> ${"😀".repeat(40)}`, "> 😀"]);
  });
});
