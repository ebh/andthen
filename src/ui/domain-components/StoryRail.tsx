import { useState, type Ref } from "react";
import { useWindowDimensions } from "react-native";
import {
  Button,
  H2,
  Paragraph,
  ScrollView,
  XStack,
  YStack,
  useMedia,
  type TamaguiElement,
} from "tamagui";

import { describeTimeLeft } from "../../client/logic/format";
import { RAIL_EDGE, RAIL_TOP, RAIL_WIDTH } from "../../client/logic/storyLayout";
import { canSkipTurn, headline, isMyTurn, turnHolder } from "../../client/logic/storyRules";
import {
  departedWriters,
  isolated,
  timeLeftPercent,
  turnWriters,
} from "../../client/logic/turnSummary";
import { wholeRowsHeight } from "../../client/logic/wholeRows";
import { shareLinkLabel } from "../../client/platform/platformShareLink";
import type { BlocksValue } from "../../client/hooks/useBlocks";
import type { StoryView } from "../../shared/api";
import { InstallButton } from "../shell/InstallButton";
import { RouteLink } from "../shell/RouteLink";
import { Wordmark } from "../shell/Wordmark";
import { Chevron } from "../shell/Chevron";
import { writeToSupport } from "../shell/contact";
import type { StoryActions } from "./StoryDetails";
import { TimeLeftBar } from "./TimeLeftBar";
import { TurnAlertsSwitch } from "./TurnAlertsSwitch";
import { WriterInitials } from "./WriterInitials";

interface AboutStoryProps extends StoryActions {
  view: StoryView;
  now: number;
  blocks: BlocksValue;
  whoWroteWhatOpen: boolean;
  headlineRef: Ref<TamaguiElement>;
  whoWroteWhatRef: Ref<TamaguiElement>;
  skipRef: Ref<TamaguiElement>;
  leaveRef: Ref<TamaguiElement>;
}

interface WritersProps {
  view: StoryView;
  blocks: BlocksValue;
  room: number;
}

type StoryRailProps = {
  offset: number;
} & (AboutStoryProps | { view: null });

const WRITERS_SHOWN = 7;
const WRITER_HEIGHT = 38;
const PASSAGES_WORTH_A_WAY_BACK = 3;
const ROOM_FOR_ACTIONS_AND_WRITERS = 660;
const ROOM_WITH_TOUCH_TARGETS = 740;
const DEPARTED_HEADING = 44;
const RAIL_PADDING = {
  paddingTop: RAIL_TOP,
  paddingRight: 20,
  paddingLeft: RAIL_EDGE,
  gap: 18,
} as const;

export function StoryRail(props: StoryRailProps) {
  const { touchable } = useMedia();
  const short =
    useWindowDimensions().height <
    (touchable ? ROOM_WITH_TOUCH_TARGETS : ROOM_FOR_ACTIONS_AND_WRITERS);

  return (
    <YStack
      role="complementary"
      aria-label="About this story"
      position="absolute"
      t={0}
      b={0}
      l={props.offset}
      z={3}
      w={RAIL_WIDTH}
      bg="background"
    >
      <ScrollView
        flex={1}
        contentContainerStyle={{ ...RAIL_PADDING, ...(!short && { height: "100%" }) }}
      >
        <RailContent {...props} short={short} />
      </ScrollView>
    </YStack>
  );
}

function RailContent(props: StoryRailProps & { short: boolean }) {
  return (
    <>
      <YStack items="flex-start" shrink={0}>
        <Wordmark />
        <XStack items="center" gap={6} minH="32px touchable:44px" mt={7} ml={3}>
          <Chevron to="left" size={11} />
          <RouteLink
            href="/"
            color="muted hover:color"
            py="0px touchable:12px"
            fontSize={15}
            textDecorationLine="none"
          >
            Your stories
          </RouteLink>
        </XStack>
      </YStack>
      {props.view !== null && <AboutStory {...props} />}
    </>
  );
}

function AboutStory({
  view,
  now,
  blocks,
  whoWroteWhatOpen,
  headlineRef,
  whoWroteWhatRef,
  skipRef,
  leaveRef,
  short,
  ...actions
}: AboutStoryProps & { short: boolean }) {
  const [room, setRoom] = useState(0);
  const [actionsHeight, setActionsHeight] = useState(0);
  const holder = turnHolder(view);
  const { endsAt } = view.turn;

  return (
    <>
      <YStack shrink={0}>
        <H2
          ref={headlineRef}
          tabIndex={-1}
          outlineStyle="none"
          fontFamily="body"
          fontSize={18}
          lineHeight="24px"
          fontWeight="600"
          color={isMyTurn(view) ? "primary" : "color"}
          overflowWrap="anywhere"
        >
          {headline(view, holder === null ? null : isolated(holder.displayName))}
        </H2>
        {endsAt !== null && (
          <>
            <Paragraph color="muted" fontSize={15} lineHeight="22px" mt={2} mb={10}>
              {describeTimeLeft(endsAt, now)}
            </Paragraph>
            <TimeLeftBar percent={timeLeftPercent(endsAt, now)} height={4} />
          </>
        )}
      </YStack>
      <YStack
        {...(short ? { shrink: 0 } : { flex: 1, minH: 0 })}
        gap={RAIL_PADDING.gap}
        onLayout={(event) => {
          setRoom(event.nativeEvent.layout.height);
        }}
      >
        <Writers
          view={view}
          blocks={blocks}
          room={short ? Infinity : room - actionsHeight - RAIL_PADDING.gap}
        />
        <YStack
          shrink={0}
          borderTopWidth={1}
          borderColor="soft"
          pt={10}
          pb={12}
          onLayout={(event) => {
            setActionsHeight(event.nativeEvent.layout.height);
          }}
        >
          <Action label={shareLinkLabel} onPress={actions.onInvite} />
          <Action
            label="Who wrote what"
            expanded={whoWroteWhatOpen}
            buttonRef={whoWroteWhatRef}
            onPress={actions.onWhoWroteWhat}
          />
          {view.passages.length > PASSAGES_WORTH_A_WAY_BACK && (
            <Action label="Go to the start" onPress={actions.onGoToStart} />
          )}
          <TurnAlertsSwitch compact />
          <InstallButton />
          {canSkipTurn(view) && (
            <Action
              label={actions.working === "skip" ? "Skipping…" : "Skip this turn"}
              {...whileWorking("skip", actions.working)}
              buttonRef={skipRef}
              onPress={actions.onSkip}
            />
          )}
          <Action label="Questions or feedback?" onPress={writeToSupport} />
          <Action
            label={actions.working === "leave" ? "Leaving…" : "Leave story"}
            destructive
            {...whileWorking("leave", actions.working)}
            buttonRef={leaveRef}
            onPress={actions.onLeave}
          />
        </YStack>
      </YStack>
    </>
  );
}

/** Shows as many whole rows as there is room for, so the actions stay in view. All of them scroll here. */
function Writers({ view, blocks, room }: WritersProps) {
  const [showAll, setShowAll] = useState(false);
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(new Map());
  const [footHeight, setFootHeight] = useState(0);
  const inTurnOrder = turnWriters(view);
  const departed = departedWriters(view);
  const shown = showAll ? inTurnOrder : inTurnOrder.slice(0, WRITERS_SHOWN);
  const rowHeights = [
    ...shown.map(({ id }) => heights.get(id) ?? 0),
    ...departed.map(
      ({ userId }, index) => (heights.get(userId) ?? 0) + (index === 0 ? DEPARTED_HEADING : 0),
    ),
  ];
  const allFit =
    shown.length === inTurnOrder.length && wholeRowsHeight(rowHeights, room) === sum(rowHeights);
  const hasFoot = showAll || !allFit;
  const listRoom = hasFoot ? room - footHeight : room;
  const whole = wholeRowsHeight(rowHeights, listRoom);
  const onlyDepartedHidden =
    shown.length === inTurnOrder.length && sum(rowHeights.slice(0, shown.length)) <= whole;
  const showMoreLabel = onlyDepartedHidden
    ? "Show who left"
    : `Show all ${inTurnOrder.length.toString()}`;
  const measured = room > 0 && rowHeights.every((height) => height > 0);

  const measure = (id: string, height: number): void => {
    setHeights((previous) =>
      previous.get(id) === height ? previous : new Map(previous).set(id, height),
    );
  };

  return (
    <YStack shrink={0}>
      <ScrollView
        scrollEnabled={showAll}
        style={{
          flexGrow: 0,
          ...(measured && {
            maxHeight: showAll && !allFit ? peekingHeight(whole, listRoom) : whole,
          }),
        }}
        mr={-10}
        contentContainerStyle={{ paddingRight: 10 }}
      >
        <YStack role="list" aria-label="Turn order">
          {shown.map((writer) => (
            <Writer
              key={writer.id}
              name={isolated(writer.displayName)}
              initials={writer.initials}
              hasTurn={writer.hasTurn}
              blocked={blocks.blockIdFor(writer.userId) !== null}
              place={[writer.isMe ? "you" : "", writer.isNext ? "next" : ""]
                .filter((word) => word !== "")
                .join(", ")}
              onHeight={(height) => {
                measure(writer.id, height);
              }}
            />
          ))}
        </YStack>
        {departed.length > 0 && (
          <>
            <Paragraph color="muted" fontSize={14} lineHeight="20px" mt={18} mb={6}>
              Left the story
            </Paragraph>
            <YStack role="list" aria-label="Left the story">
              {departed.map(({ userId, displayName, initials }) => (
                <Writer
                  key={userId}
                  name={isolated(displayName)}
                  initials={initials}
                  hasTurn={false}
                  blocked={blocks.blockIdFor(userId) !== null}
                  place=""
                  onHeight={(height) => {
                    measure(userId, height);
                  }}
                />
              ))}
            </YStack>
          </>
        )}
      </ScrollView>
      {hasFoot && (
        <YStack
          onLayout={(event) => {
            setFootHeight(event.nativeEvent.layout.height);
          }}
        >
          <Button
            {...action}
            onPress={() => {
              setShowAll(!showAll);
            }}
          >
            <Button.Text {...actionText} color="muted">
              {showAll ? "Show fewer" : showMoreLabel}
            </Button.Text>
          </Button>
        </YStack>
      )}
    </YStack>
  );
}

/** Half a row at the end shows that the list scrolls. */
function peekingHeight(whole: number, room: number): number {
  const half = WRITER_HEIGHT / 2;

  return whole + half <= room ? whole + half : whole - half;
}

function sum(numbers: readonly number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}

interface WriterProps {
  name: string;
  initials: string;
  hasTurn: boolean;
  blocked: boolean;
  place: string;
  onHeight: (height: number) => void;
}

function Writer({ name, initials, hasTurn, blocked, place, onHeight }: WriterProps) {
  return (
    <XStack
      role="listitem"
      items="center"
      gap={10}
      minH={WRITER_HEIGHT}
      onLayout={(event) => {
        onHeight(event.nativeEvent.layout.height);
      }}
    >
      <WriterInitials initials={initials} hasTurn={hasTurn} />
      <YStack flex={1}>
        <Paragraph
          fontSize={15}
          lineHeight="19px"
          color={hasTurn ? "color" : "muted"}
          fontWeight={hasTurn ? "600" : "400"}
          overflowWrap="anywhere"
        >
          {name}
        </Paragraph>
        {blocked && (
          <Paragraph fontSize={13} lineHeight="16px" color="muted">
            Blocked by you
          </Paragraph>
        )}
      </YStack>
      {place !== "" && (
        <Paragraph fontSize={13} lineHeight="19px" color="muted">
          {place}
        </Paragraph>
      )}
    </XStack>
  );
}

/** What was asked keeps its button on, because its question gives focus back to it. */
function whileWorking(action: "skip" | "leave", working: StoryActions["working"]) {
  return { busy: working === action, disabled: working !== null && working !== action };
}

interface ActionProps {
  label: string;
  destructive?: boolean;
  disabled?: boolean;
  busy?: boolean;
  expanded?: boolean;
  buttonRef?: Ref<TamaguiElement>;
  onPress: () => void;
}

function Action({
  label,
  destructive = false,
  disabled = false,
  busy = false,
  expanded,
  buttonRef,
  onPress,
}: ActionProps) {
  return (
    <Button
      {...action}
      {...(buttonRef !== undefined && { ref: buttonRef })}
      {...(expanded !== undefined && { "aria-expanded": expanded })}
      disabled={disabled}
      aria-busy={busy}
      onPress={() => {
        if (!busy) {
          onPress();
        }
      }}
    >
      <Button.Text {...actionText} color={destructive ? "error" : "color"}>
        {label}
      </Button.Text>
    </Button>
  );
}

const action = {
  size: "xl",
  variant: "quiet",
  h: "auto",
  minH: "34px touchable:44px",
  px: 0,
  py: 5,
  borderWidth: 0,
  justify: "flex-start",
  bg: "transparent hover:transparent press:transparent",
} as const;

const actionText = { fontSize: 15, lineHeight: "19px", fontWeight: "400" } as const;
