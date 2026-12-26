import { z } from "zod";

import { findOpenReport } from "../db/reportRepo";
import type { Db } from "../db/storyRepo";
import { reportEmail, type ReportEmail } from "./reportEmail";

/** Sends a report's email to the owner of the service. */
export interface ReportMailer {
  send: (email: ReportEmail) => Promise<void>;
}

const REPORT_SENDER = "reports@andthen.page";

// The inbox is a Worker secret, so the generated `Env` type does not list it.
const mailerConfigSchema = z.object({
  REPORT_EMAIL: z.custom<SendEmail>(
    (value) => z.object({ send: z.function() }).safeParse(value).success,
  ),
  REPORT_INBOX: z.string().min(1),
});

/** The mailer for this `env`, or null when the binding or the inbox is missing. */
export function selectReportMailer(env: object): ReportMailer | null {
  const config = mailerConfigSchema.safeParse(env);
  if (!config.success) {
    return null;
  }

  const { REPORT_EMAIL, REPORT_INBOX } = config.data;

  return {
    send: async ({ subject, text }) => {
      await REPORT_EMAIL.send({ to: REPORT_INBOX, from: REPORT_SENDER, subject, text });
    },
  };
}

const errorWithCodeSchema = z.object({ code: z.string() });

/**
 * Emails one saved report. A failure is logged and never thrown: the report stays open for
 * `pnpm moderate`. The log names the report and an error code, never the text or the inbox.
 */
export async function emailReport(
  db: Db,
  mailer: ReportMailer | null,
  { reportId, environment }: { reportId: string; environment: string },
): Promise<void> {
  const notSent = (code: string) => {
    console.error("Report email not sent", { reportId, code });
  };
  if (mailer === null) {
    notSent("not_configured");
    return;
  }

  try {
    const report = await findOpenReport(db, reportId);
    if (report === null) {
      return;
    }
    await mailer.send(reportEmail(report, environment));
  } catch (error) {
    const coded = errorWithCodeSchema.safeParse(error);
    notSent(coded.success ? coded.data.code : "unknown");
  }
}
