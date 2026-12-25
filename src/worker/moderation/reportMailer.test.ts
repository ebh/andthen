import { describe, expect, it, vi } from "vitest";

import { selectReportMailer } from "./reportMailer";

const email = { subject: "A subject", text: "Some text" };

describe("selectReportMailer", () => {
  it("sends from the reports address to the inbox secret", async () => {
    const send = vi.fn<(message: unknown) => Promise<{ messageId: string }>>(() =>
      Promise.resolve({ messageId: "m" }),
    );

    await selectReportMailer({
      REPORT_EMAIL: { send },
      REPORT_INBOX: "owner@example.com",
    })?.send(email);

    expect(send).toHaveBeenCalledExactlyOnceWith({
      to: "owner@example.com",
      from: "reports@andthen.page",
      subject: "A subject",
      text: "Some text",
    });
  });

  it.each([
    { REPORT_EMAIL: { send: () => null } },
    { REPORT_EMAIL: { send: () => null }, REPORT_INBOX: "" },
    { REPORT_INBOX: "owner@example.com" },
    { REPORT_EMAIL: {}, REPORT_INBOX: "owner@example.com" },
  ])("is null when something is missing: %o", (env) => {
    expect(selectReportMailer(env)).toBeNull();
  });
});
