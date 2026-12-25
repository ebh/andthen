import type { ReactNode, RefObject } from "react";
import { Button, ScrollView, YStack } from "tamagui";

import type { RevealedPassages } from "../../client/logic/blocks";
import type { OpenPanel } from "../../client/logic/pageCover";
import { columnWidth, type PanelPlace, type StoryLayout } from "../../client/logic/storyLayout";
import type { BlocksValue } from "../../client/hooks/useBlocks";
import type { PassageView, StoryView } from "../../shared/api";
import { focusHeadingIn } from "../../client/platform/platformFocus";
import { AnnouncementRegion } from "../shell/AnnouncementRegion";
import { signButton } from "../shell/buttonStyles";
import { Chevron } from "../shell/Chevron";
import { PanelHeading } from "../shell/PanelHeading";
import { RaisedPanel, type PanelContent } from "../shell/RaisedPanel";
import { StoryDetails, type StoryActions } from "./StoryDetails";
import {
  SuggestionReportChoices,
  SuggestionReportHeading,
  SuggestionReportIntro,
  type SuggestionReportProps,
} from "./SuggestionReport";
import { PassageList, WriterFilter } from "./WhoWroteWhat";

interface StoryPanelsProps {
  open: OpenPanel | null;
  layout: StoryLayout;
  view: StoryView;
  now: number;
  blocks: BlocksValue;
  myUserId: string;
  revealedPassages: RevealedPassages;
  pickedPassageId: string | null;
  writer: string | null;
  onWriterChange: (userId: string | null) => void;
  suggestions: ReactNode;
  /** The suggestions are asking for consent, a choice a part-height sheet would cut off. */
  askingConsent: boolean;
  /** The report of a suggestion, which takes the list's place. */
  suggestionReport: SuggestionReportProps | null;
  toast: ReactNode;
  actions: StoryActions;
  onBack: () => void;
  onClose: () => void;
  opener: RefObject<unknown>;
  onJump: (passage: PassageView) => void;
  onBlockChange: (passage: PassageView) => void;
  onReport: (passage: PassageView, openerId: string) => void;
  /** The report being made, shown over whatever else is open. */
  report: ReportPanel | null;
}

export interface ReportPanel {
  /** What a reason does, or why it did not go. Null once there is nothing to report. */
  intro: ReactNode;
  content: ReactNode;
  /** The passage has gone since the report was opened. */
  gone: boolean;
  onClose: () => void;
}

const TITLES = { details: "The story", who: "Who wrote what", suggestions: "Suggestions" } as const;
const REPORT_TITLE = "Report this passage";
const MANY_WRITERS = 6;

export function StoryPanels(props: StoryPanelsProps) {
  const { open, layout, onClose, report } = props;
  const column =
    open === "who" && layout.kind === "desk" ? (
      <WhoWroteWhatColumn {...props} panel={layout.panel} />
    ) : null;
  const raised = column === null && open !== null ? panelContent(open, props) : null;

  return (
    <>
      {column}
      <RaisedPanel
        shape={layout.kind === "phone" ? "sheet" : "panel"}
        content={report === null ? raised : reportContent(report, props)}
        onClose={report === null ? onClose : report.onClose}
        opener={props.opener}
      />
    </>
  );
}

function reportContent(
  { intro, content, gone, onClose }: ReportPanel,
  { layout, toast }: StoryPanelsProps,
): PanelContent {
  return {
    title: REPORT_TITLE,
    showing: "report",
    tall: false,
    // At a large text size the message would leave the reasons no room above the list.
    header: (
      <>
        {/* The reasons go with the passage, and focus would go with them. */}
        <YStack {...(gone && { ref: focusHeadingIn })}>
          <PanelHeading
            title={REPORT_TITLE}
            closeLabel="Close"
            onClose={onClose}
            onPhone={layout.kind === "phone"}
          />
        </YStack>
        {!layout.largeText && intro}
      </>
    ),
    body: (
      <>
        {layout.largeText && intro}
        {content}
      </>
    ),
    foot: toast,
  };
}

function panelContent(open: OpenPanel, props: StoryPanelsProps): PanelContent {
  const { view, now, blocks, writer } = props;
  const parts = { ...props, open, column: null };

  if (open === "suggestions" && props.suggestionReport !== null) {
    return suggestionReportContent(props.suggestionReport, props);
  }

  return {
    title: TITLES[open],
    showing: `${open} ${writer ?? ""}`,
    tall:
      open === "who" ||
      (open === "details" && view.participants.length > MANY_WRITERS) ||
      (open === "suggestions" && props.askingConsent),
    header: (
      <>
        <Heading {...parts} />
        {open === "who" && <Filter {...parts} />}
      </>
    ),
    body: (
      <>
        {open === "details" && (
          <StoryDetails view={view} now={now} blocks={blocks} {...props.actions} />
        )}
        {open === "who" && <List {...parts} />}
        {open === "suggestions" && props.suggestions}
      </>
    ),
    foot: props.toast,
  };
}

function suggestionReportContent(
  { report, stepRef, onBack, onChoose }: SuggestionReportProps,
  { layout, toast, onClose }: StoryPanelsProps,
): PanelContent {
  const intro = <SuggestionReportIntro error={report.error} />;

  return {
    // The sheet keeps its name: a new one would take focus to its heading on the way back too.
    title: TITLES.suggestions,
    showing: "suggestion report",
    tall: false,
    // At a large text size the message would leave the reasons no room above the list.
    header: (
      <>
        <SuggestionReportHeading onBack={onBack} onClose={onClose} />
        {!layout.largeText && <YStack pb={8}>{intro}</YStack>}
      </>
    ),
    body: (
      <SuggestionReportChoices
        report={report}
        stepRef={stepRef}
        intro={layout.largeText && intro}
        onChoose={onChoose}
      />
    ),
    foot: toast,
  };
}

interface PanelPartProps extends StoryPanelsProps {
  open: OpenPanel;
  /** Where a desk draws the passages as a column, and null in a sheet or a panel. */
  column: PanelPlace | null;
}

function WhoWroteWhatColumn({ panel, ...props }: StoryPanelsProps & { panel: PanelPlace }) {
  const parts = { ...props, open: "who", column: panel } as const;

  return (
    <SideColumn panel={panel} label={TITLES.who} onClose={props.onClose}>
      <YStack px={14} pt={18}>
        <Heading {...parts} />
        <Filter {...parts} />
      </YStack>
      <ScrollView flex={1} key={props.writer}>
        <YStack px={14} pb={22}>
          <List {...parts} />
        </YStack>
      </ScrollView>
    </SideColumn>
  );
}

function Heading({ open, layout, column, onBack, onClose }: PanelPartProps) {
  return (
    <PanelHeading
      title={TITLES[open]}
      closeLabel={open === "suggestions" ? "Close suggestions" : "Close"}
      onClose={onClose}
      narrow={column !== null}
      onPhone={layout.kind === "phone"}
      start={
        open === "who" && column === null ? (
          <Button
            {...signButton}
            ml={-14}
            aria-label="Back to the story’s details"
            onPress={onBack}
          >
            <Chevron to="left" size={11} />
          </Button>
        ) : null
      }
    />
  );
}

function Filter({ view, myUserId, writer, onWriterChange, column }: PanelPartProps) {
  return (
    <WriterFilter
      passages={view.passages}
      myUserId={myUserId}
      writer={writer}
      onWriterChange={onWriterChange}
      wraps={column !== null}
    />
  );
}

function List({ view, column, pickedPassageId, ...props }: PanelPartProps) {
  return (
    <PassageList
      passages={view.passages}
      myUserId={props.myUserId}
      writer={props.writer}
      onWriterChange={props.onWriterChange}
      blocks={props.blocks}
      revealedPassages={props.revealedPassages}
      now={props.now}
      pickedPassageId={column === null ? null : pickedPassageId}
      panel={column}
      onJump={props.onJump}
      onBlockChange={props.onBlockChange}
      onReport={props.onReport}
    />
  );
}

function SideColumn({
  panel,
  label,
  onClose,
  children,
}: {
  panel: PanelPlace;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const over = panel === "over";

  return (
    <>
      {over && (
        <YStack
          theme="scrim"
          position="absolute"
          t={0}
          b={0}
          l={0}
          r={0}
          z={20}
          bg="background"
          opacity={0.55}
          onPress={onClose}
        />
      )}
      <YStack
        role="region"
        aria-label={label}
        {...(over && { ref: focusHeadingIn })}
        theme="level2"
        position="absolute"
        t={0}
        b={0}
        r={0}
        z={over ? 21 : 8}
        w={columnWidth(panel)}
        bg="background"
        borderLeftWidth={1}
        borderColor="soft"
      >
        {children}
        {over && <AnnouncementRegion />}
      </YStack>
    </>
  );
}
