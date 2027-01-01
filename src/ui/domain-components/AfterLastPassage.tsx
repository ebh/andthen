import { useState, type Ref } from "react";
import { Button, Paragraph, Text, XStack, YStack, type TamaguiElement } from "tamagui";

import { turnAlertsMessages } from "../../client/platform/platformTurnAlertsMessages";
import { shareLinkLabel } from "../../client/platform/platformShareLink";
import { turnLine } from "../../client/logic/turnSummary";
import { switchFlags, useTurnAlerts } from "../../client/services/turnAlerts";
import type { StoryView } from "../../shared/api";
import { BlocksLoadFailure } from "./BlocksLoadFailure";
import { buttonTextStyle, primaryButton, secondaryButton } from "../shell/buttonStyles";
import { noteStyle } from "../shell/textStyles";
import { useHeldLabelWidth } from "../shell/useHeldLabelWidth";

interface AfterLastPassageProps {
  view: StoryView;
  outOfDate: boolean;
  blocksFailed: boolean;
  composing: boolean;
  wide: boolean;
  justAdded: boolean;
  endRef: Ref<TamaguiElement>;
  onRefresh: () => void;
  onInvite: () => void;
}

const REFRESH_FAILED = "Couldn’t refresh the story. What you see may be out of date.";

export function AfterLastPassage(props: AfterLastPassageProps) {
  const { view, outOfDate, blocksFailed, composing, wide, endRef } = props;
  if (!outOfDate && !blocksFailed && composing && view.turn.holderId !== null) {
    return null;
  }

  return (
    <YStack
      ref={endRef}
      tabIndex={-1}
      outlineStyle="none"
      mt={wide ? 64 : 32}
      gap={32}
      items="flex-start"
    >
      <BlocksLoadFailure hidesText={blocksFailed} />
      {outOfDate ? <RefreshFailure onRefresh={props.onRefresh} /> : <Turn {...props} />}
    </YStack>
  );
}

function RefreshFailure({ onRefresh }: { onRefresh: () => void }) {
  const [trying, setTrying] = useState(false);

  return (
    <YStack gap={12} items="flex-start">
      <Paragraph role="alert" {...noteStyle} color="error">
        {REFRESH_FAILED}
      </Paragraph>
      <Button
        {...secondaryButton}
        aria-busy={trying}
        onPress={() => {
          setTrying(true);
          setTimeout(() => {
            setTrying(false);
          }, TRYING_MS);
          onRefresh();
        }}
      >
        {trying ? "Trying…" : "Try again"}
      </Button>
    </YStack>
  );
}

const TRYING_MS = 1000;

/** Keeps the offer mounted when somebody joins, so its confirmation is not lost. */
const OFFER_KEY = "notify-offer";

function Turn({ view, composing, justAdded, onInvite }: AfterLastPassageProps) {
  const line = turnLine(view);
  if (view.turn.holderId === null) {
    return (
      <XStack w="100%" gap={12} items="flex-start" flexWrap="wrap">
        <Paragraph {...noteStyle} color="muted" w="100%">
          Nobody else has joined yet. Share the invite link with your friends. The first to join
          gets the next turn.
        </Paragraph>
        <Button {...primaryButton} onPress={onInvite}>
          {shareLinkLabel}
        </Button>
        <NotifyOffer key={OFFER_KEY} />
      </XStack>
    );
  }
  if (composing || line === null) {
    return null;
  }

  return (
    <XStack w="100%" gap={12} items="flex-start" flexWrap="wrap">
      <Paragraph {...noteStyle} color="muted" w="100%">
        {justAdded && "Added. "}
        <Text {...noteStyle} fontFamily="body" color="color" fontWeight="600">
          {line.now}
        </Text>{" "}
        {line.mine}
      </Paragraph>
      <NotifyOffer key={OFFER_KEY} />
    </XStack>
  );
}

function NotifyOffer() {
  const { state, turnOn } = useTurnAlerts();
  const [asked, setAsked] = useState(false);
  const heldLabelWidth = useHeldLabelWidth(state.type === "ready" && switchFlags(state).busy);
  if (state.type !== "ready") {
    return null;
  }

  const { on, busy, failed } = switchFlags(state);
  if (on) {
    return asked ? (
      <Paragraph role="status" {...noteStyle} color="muted" w="100%">
        You’ll be told when it’s your turn.
      </Paragraph>
    ) : null;
  }
  // Busy without a press here is the check at load, which may find that they are on already, or
  // the switch in the story's details, which shows its own progress.
  if (busy && !asked) {
    return null;
  }

  return (
    <>
      <Button
        {...secondaryButton}
        aria-busy={busy}
        onPress={() => {
          setAsked(true);
          if (!busy) {
            void turnOn();
          }
        }}
      >
        <YStack items="center" {...heldLabelWidth}>
          <Button.Text {...buttonTextStyle} color={secondaryButton.color}>
            {busy ? "Turning on…" : "Notify me when it’s my turn"}
          </Button.Text>
        </YStack>
      </Button>
      {failed && (
        <Paragraph role="alert" {...noteStyle} color="error" w="100%">
          {turnAlertsMessages.turnOnFailed}
        </Paragraph>
      )}
    </>
  );
}
