import type { ReportEmail } from "../moderation/reportEmail";
import type { ReportMailer } from "../moderation/reportMailer";

export interface FakeReportMailer extends ReportMailer {
  /** Every email, in order. */
  sent: ReportEmail[];
  /** What the next sends reject with; null delivers them. */
  failure: Error | null;
}

export function createFakeReportMailer(): FakeReportMailer {
  const fake: FakeReportMailer = {
    sent: [],
    failure: null,
    send: (email) => {
      fake.sent.push(email);

      return fake.failure === null ? Promise.resolve() : Promise.reject(fake.failure);
    },
  };

  return fake;
}
