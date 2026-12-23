import type { ReactNode, RefObject } from "react";
import { Button, ScrollView, YStack } from "tamagui";

import type { RevealedPassages } from "../../client/logic/blocks";
import type { OpenPanel } from "../../client/logic/pageCover";
import type { PanelPlace, StoryLayout } from "../../client/logic/storyLayout";
import type { BlocksValue } from "../../client/hooks/useBlocks";
import type { PassageView, StoryView } from "../../shared/api";
import { focusHeadingIn } from "../../client/platform/platformFocus";
import { AnnouncementRegion } from "../shell/AnnouncementRegion";
import { signButton } from "../shell/buttonStyles";
import { Chevron } from "../shell/Chevron";
import { PanelHeading } from "../shell/PanelHeading";
import { RaisedPanel, type PanelContent } from "../shell/RaisedPanel";
import { StoryDetails, type StoryActions } from "./StoryDetails";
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
  toast: ReactNode;
  actions: StoryActions;
  onBack: () => void;
  onClose: () => void;
  opener: RefObject<unknown>;
  onJump: (passage: PassageView) => void;
  onBlockChange: (passage: PassageView) => void;
}

const TITLES = { details: "The story", who: "Who wrote what", suggestions: "Suggestions" } as const;
const MANY_WRITERS = 6;
const PANEL_WIDTH = 264;
const PANEL_OVER_WIDTH = 320;

export function StoryPanels(props: StoryPanelsProps) {
  const { open, layout, onClose } = props;
  if (open === "who" && layout.kind === "desk") {
    return <WhoWroteWhatColumn {...props} panel={layout.panel} />;
  }

  return (
    <RaisedPanel
      shape={layout.kind === "phone" ? "sheet" : "panel"}
      content={open === null ? null : panelContent(open, props)}
      onClose={onClose}
      opener={props.opener}
    />
  );
}

function panelContent(open: OpenPanel, props: StoryPanelsProps): PanelContent {
  const { view, now, blocks, writer } = props;
  const parts = { ...props, open, column: null };

  return {
    title: TITLES[open],
    showing: `${open} ${writer ?? ""}`,
    tall: open === "who" || (open === "details" && view.participants.length > MANY_WRITERS),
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
    overlay: props.toast,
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
    <SideColumn over={panel === "over"} label={TITLES.who} onClose={props.onClose}>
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
    />
  );
}

function SideColumn({
  over,
  label,
  onClose,
  children,
}: {
  over: boolean;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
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
        w={over ? PANEL_OVER_WIDTH : PANEL_WIDTH}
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
