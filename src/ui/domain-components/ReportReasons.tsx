import { Button, Paragraph, XStack, YStack } from "tamagui";

import type { Report } from "../../client/hooks/useReport";
import { REPORT_NOT_SENT, REPORT_PASSAGE_GONE } from "../../client/logic/report";
import { reportReasonSchema, type ReportReason } from "../../shared/api";
import { REPORT_REASON_LABELS } from "../../shared/reports";
import { buttonTextStyle, secondaryButton } from "../shell/buttonStyles";
import { noteStyle } from "../shell/textStyles";

interface ReportReasonsProps {
  report: Pick<Report, "sending">;
  /** The passage has gone since the report was opened. */
  gone: boolean;
  onChoose: (reason: ReportReason) => void;
}

/** Choosing a reason sends the report. */
export function ReportReasons({ report, gone, onChoose }: ReportReasonsProps) {
  const { sending } = report;

  if (gone) {
    return (
      <Paragraph role="alert" {...noteStyle} color="muted" pt={8}>
        {REPORT_PASSAGE_GONE}
      </Paragraph>
    );
  }

  return (
    <YStack gap={10} pt={10}>
      {reportReasonSchema.options.map((reason) => (
        <Button
          key={reason}
          {...secondaryButton}
          // One edge for all, so that a label which wraps doesn't look out of place.
          justify="flex-start"
          aria-busy={sending === reason}
          disabled={sending !== null && sending !== reason}
          onPress={() => {
            onChoose(reason);
          }}
        >
          <ReasonOrSending label={REPORT_REASON_LABELS[reason]} sending={sending === reason} />
        </Button>
      ))}
    </YStack>
  );
}

/**
 * The reason keeps its room under "Sending…", which is shorter: a button that shrank would move a
 * list scrolled to its end, and the list would not move back.
 */
function ReasonOrSending({ label, sending }: { label: string; sending: boolean }) {
  return (
    <XStack flex={1}>
      <Button.Text {...buttonTextStyle} {...reasonText} {...(sending && unseen)}>
        {label}
      </Button.Text>
      {sending && (
        <Button.Text {...buttonTextStyle} {...reasonText} x="-100%">
          Sending…
        </Button.Text>
      )}
    </XStack>
  );
}

/**
 * What choosing a reason does, or why the last one did not go. They share one place, which also
 * holds room for the usual failure and for `longerErrors`, so that nothing under it moves when a
 * send fails. Each is moved by a transform because a store app leaves a child pulled over by a
 * negative margin out of the height.
 */
export function ReportIntroOrError({
  intro,
  error,
  longerErrors = USUAL_ONLY,
}: {
  intro: string;
  error: string | null;
  /** Failures that can take more lines here than the usual one. */
  longerErrors?: string[];
}) {
  const kept = [REPORT_NOT_SENT, ...longerErrors];

  return (
    <XStack pt={8}>
      <Paragraph {...place} {...noteStyle} color="muted" {...(error !== null && unseen)}>
        {intro}
      </Paragraph>
      {kept.map((message, index) => (
        <Paragraph key={message} {...place} {...noteStyle} {...unseen} x={overFirst(index + 1)}>
          {message}
        </Paragraph>
      ))}
      {error !== null && (
        <Paragraph
          role="alert"
          {...place}
          {...noteStyle}
          x={overFirst(kept.length + 1)}
          color="error"
        >
          {error}
        </Paragraph>
      )}
    </XStack>
  );
}

const USUAL_ONLY: string[] = [];
const place = { width: "100%", shrink: 0 } as const;
const reasonText = { ...place, color: "color", text: "left" } as const;
/** The move that puts the child `index` places along over the first one. */
const overFirst = (index: number) => `-${(index * 100).toString()}%` as const;
// An element with no opacity is still drawn over its neighbours, where it would take their presses.
const unseen = { opacity: 0, pointerEvents: "none", "aria-hidden": true } as const;
