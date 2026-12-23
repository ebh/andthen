import { Button, Paragraph, Text, XStack, YStack, type TamaguiElement } from "tamagui";
import type { RefObject } from "react";

import { describeTimeLeft } from "../../client/logic/format";
import type { StoryLayout } from "../../client/logic/storyLayout";
import { headline, isMyTurn, turnHolder } from "../../client/logic/storyRules";
import {
  endsSoon,
  isolated,
  shortTimeLeft,
  shortenedName,
  timeLeftPercent,
  turnWriters,
  whoIsNext,
} from "../../client/logic/turnSummary";
import { useFontScale } from "../../client/hooks/useFontScale";
import type { StoryView } from "../../shared/api";
import { Chevron } from "../shell/Chevron";
import { fixedTextSize } from "../shell/textStyles";
import { TimeLeftBar } from "./TimeLeftBar";
import { WriterInitials } from "./WriterInitials";

interface TurnBarProps {
  view: StoryView;
  now: number;
  layout: StoryLayout;
  isWeb: boolean;
  buttonRef: RefObject<TamaguiElement | null>;
  onPress: () => void;
}

const MAX_TEXT_SCALE = 1.25;

export function TurnBar({ view, now, layout, isWeb, buttonRef, onPress }: TurnBarProps) {
  const holder = turnHolder(view);
  const holderName = holder === null ? null : isolated(holder.displayName);
  const { endsAt } = view.turn;
  const writers = turnWriters(view);
  const shown = writers.slice(0, initialsShown(layout, isWeb));
  const more = writers.length - shown.length;
  const next = whoIsNext(view);
  const textScale = Math.min(useFontScale(), MAX_TEXT_SCALE);

  return (
    <Button
      ref={buttonRef}
      size="xl"
      variant="quiet"
      h="auto"
      minH={44}
      shrink={1}
      p={0}
      px={0}
      rounded={22}
      borderWidth={0}
      aria-haspopup="dialog"
      aria-label={`${headline(view, holderName)}${endsAt === null ? "" : `, ${describeTimeLeft(endsAt, now)}`}. Story details`}
      onPress={onPress}
    >
      <XStack items="center" shrink={1} gap={10} py={4} pl={6} pr={isWeb ? 2 : 15}>
        <XStack items="flex-start" gap={3} shrink={0}>
          {shown.map(({ id, initials, hasTurn }) => (
            <YStack key={id} gap={3} w={28}>
              <WriterInitials initials={initials} hasTurn={hasTurn} />
              {hasTurn && endsAt !== null && (
                <TimeLeftBar percent={timeLeftPercent(endsAt, now)} height={3} />
              )}
            </YStack>
          ))}
          {more > 0 && !(layout.largeText && layout.kind === "phone") && (
            <Text
              aria-hidden
              {...fixedTextSize}
              fontFamily="body"
              fontSize={12}
              lineHeight="28px"
              pl={2}
              color="muted"
            >
              +{more}
            </Text>
          )}
        </XStack>
        <YStack shrink={1}>
          <Paragraph
            {...lineStyle(14 * textScale)}
            numberOfLines={1}
            fontWeight="600"
            color={isMyTurn(view) ? "primary" : "color"}
          >
            {turnWords(view, longestName(layout, isWeb) / textScale)}
          </Paragraph>
          <Paragraph {...lineStyle(12.3 * textScale)} numberOfLines={1} color="muted">
            {endsAt === null ? (
              "for someone to join"
            ) : (
              <>
                <Text
                  {...lineStyle(12.3 * textScale)}
                  {...(endsSoon(endsAt, now)
                    ? { color: "color", fontWeight: "600" }
                    : { color: "muted" })}
                >
                  {shortTimeLeft(endsAt, now)}
                </Text>
                {next !== "" && ` · ${next}`}
              </>
            )}
          </Paragraph>
        </YStack>
        <YStack mt={-3}>
          <Chevron to="down" />
        </YStack>
      </XStack>
    </Button>
  );
}

function turnWords(view: StoryView, longest: number): string {
  if (isMyTurn(view)) {
    return "Your turn";
  }
  const holder = turnHolder(view);

  return holder === null
    ? "Waiting"
    : `${isolated(shortenedName(holder.displayName, longest))}’s turn`;
}

function longestName({ kind, narrowPhone }: StoryLayout, isWeb: boolean): number {
  if (kind === "phone") {
    return narrowPhone ? 10 : 14;
  }

  // The store app's header gives the bar less room than the web page does.
  return isWeb ? 30 : 21;
}

function initialsShown({ kind, largeText }: StoryLayout, isWeb: boolean): number {
  if (kind === "phone") {
    return largeText || isWeb ? 1 : 2;
  }

  return largeText ? 3 : 4;
}

// The native header does not grow with the text, so the bar scales its own words, up to a point.
function lineStyle(fontSize: number) {
  return {
    ...fixedTextSize,
    fontFamily: "body",
    fontSize,
    lineHeight: 1.25,
  } as const;
}
