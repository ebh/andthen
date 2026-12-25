import type { ReportReason } from "./api.ts";

/** How each reason reads, to the person reporting and to the person who gets the report. */
export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  hate_harassment_threats: "Hate, harassment or threats",
  sexual_content: "Sexual content",
  violence_self_harm_terrorism: "Promotes violence, self-harm or terrorism",
  copied_work: "Copies someone else’s work",
  other: "Something else that breaks the rules",
};
