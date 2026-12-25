import type { ReactNode, Ref } from "react";
import { Button, H3, Paragraph, YStack, type TamaguiElement } from "tamagui";

import type { SuggestionReport as Report } from "../../client/hooks/useReport";
import { REPORT_LIMIT_REACHED } from "../../client/logic/report";
import { focusHeadingIn, focusOrAnnounce, showInList } from "../../client/platform/platformFocus";
import type { ReportReason } from "../../shared/api";
import { signButton, textButton } from "../shell/buttonStyles";
import { Chevron } from "../shell/Chevron";
import { PanelHeading } from "../shell/PanelHeading";
import { sectionTitleStyle } from "../shell/textStyles";
import { ReportIntroOrError, ReportReasons } from "./ReportReasons";

export interface SuggestionReportProps {
  report: Report;
  /** Holds an element for as long as the step is on screen. */
  stepRef: Ref<TamaguiElement>;
  onBack: () => void;
  onChoose: (reason: ReportReason) => void;
}

const SUGGESTION_REPORT_TITLE = "Report this suggestion";
const BACK = "Back to suggestions";

/** The reasons for reporting one suggestion, in the place of the list it came from. */
export function SuggestionReport({ report, stepRef, onBack, onChoose }: SuggestionReportProps) {
  return (
    <YStack>
      <Button {...textButton} self="flex-start" onPress={onBack}>
        {BACK}
      </Button>
      <H3
        ref={arrive}
        tabIndex={-1}
        outlineStyle="none"
        {...sectionTitleStyle}
        fontSize={19}
        lineHeight="26px"
      >
        {SUGGESTION_REPORT_TITLE}
      </H3>
      <SuggestionReportChoices
        report={report}
        stepRef={stepRef}
        intro={<SuggestionReportIntro error={report.error} />}
        onChoose={onChoose}
      />
    </YStack>
  );
}

/** The top of a sheet that holds the reasons: what does not scroll away from them. */
export function SuggestionReportHeading({
  onBack,
  onClose,
}: Pick<SuggestionReportProps, "onBack"> & { onClose: () => void }) {
  return (
    <YStack ref={arriveInSheet}>
      <PanelHeading
        title={SUGGESTION_REPORT_TITLE}
        closeLabel="Close suggestions"
        onClose={onClose}
        onPhone
        start={
          <Button {...signButton} ml={-14} aria-label={BACK} onPress={onBack}>
            <Chevron to="left" size={11} />
          </Button>
        }
      />
    </YStack>
  );
}

export function SuggestionReportIntro({ error }: { error: string | null }) {
  return (
    <ReportIntroOrError
      intro="Choosing a reason sends your report."
      error={error}
      longerErrors={[REPORT_LIMIT_REACHED]}
    />
  );
}

/** The suggestion and the reasons for reporting it. */
export function SuggestionReportChoices({
  report,
  stepRef,
  intro,
  onChoose,
}: Omit<SuggestionReportProps, "onBack"> & { intro?: ReactNode }) {
  return (
    <YStack ref={stepRef}>
      <Paragraph mt={8} fontFamily="story" fontSize={17} lineHeight="25px">
        {report.suggestionText}
      </Paragraph>
      {intro}
      <ReportReasons report={report} gone={false} onChoose={onChoose} />
    </YStack>
  );
}

// Outside the components, so that each is the same ref at every render and runs only on arrival.
function arrive(node: unknown): void {
  focusOrAnnounce(node, SUGGESTION_REPORT_TITLE);
  showInList(node);
}

function arriveInSheet(node: unknown): void {
  focusOrAnnounce(node, SUGGESTION_REPORT_TITLE);
  focusHeadingIn(node);
}
