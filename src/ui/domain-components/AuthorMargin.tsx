import { useRef, useState, type KeyboardEvent } from "react";
import { Button, Paragraph, XStack, YStack, isWeb, type TamaguiElement } from "tamagui";

import { marginPlaces } from "../../client/logic/marginPlaces";
import { describePassageTime } from "../../client/logic/passageTime";
import { mayReport } from "../../client/logic/storyRules";
import { MARGIN_WIDTH } from "../../client/logic/storyLayout";
import { marginNames, type MarginName, type StoryRow } from "../../client/logic/storyRows";
import { useStore } from "../../client/hooks/useStore";
import type { PassageView } from "../../shared/api";
import { smallNoteStyle } from "../shell/textStyles";
import type { StoryTextProps } from "./StoryText";

interface AuthorMarginProps extends StoryTextProps {
  rows: readonly StoryRow[];
  /** The passages under the pointer: one from its text, or all that a name stands for. */
  pointedAt: readonly string[];
  onPointAt: (passageIds: readonly string[]) => void;
}

interface NameProps extends AuthorMarginProps {
  name: MarginName;
  picked: PassageView | null;
  passageNumber: number;
  isTabStop: boolean;
  buttonRef: (node: TamaguiElement | null) => void;
  onNameHeight: (height: number) => void;
  onPress: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
}

const NAME_LINE = 20;
const NAME_HEIGHT = 24;

export function AuthorMargin(props: AuthorMarginProps) {
  const { rows, passages, places, marginBlank, pickedPassageId, onPick, onUnpick } = props;
  const measured = useStore(places);
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(new Map());
  const [nameHeights, setNameHeights] = useState<ReadonlyMap<string, number>>(new Map());
  const [lastFocused, setLastFocused] = useState<string | null>(null);
  const buttons = useRef(new Map<string, TamaguiElement>());

  const namedRows = rows.map((row) => ({
    id: row.id,
    ruled: !row.continues && !row.marked,
    names: marginNames(row),
  }));
  const names = namedRows.flatMap((row) => row.names);
  const placed = marginPlaces(namedRows, measured, (passageId) => {
    const nameHeight = nameHeights.get(passageId) ?? NAME_HEIGHT;

    return {
      height: heights.get(passageId) ?? nameHeight,
      firstLine: nameHeight > NAME_LINE * 1.8 ? NAME_LINE : nameHeight,
    };
  });
  const tabStop =
    names.find(({ passageId }) => passageId === lastFocused) ??
    names.find(({ run }) => pickedPassageId !== null && run.includes(pickedPassageId)) ??
    names.at(-1);

  const moveFocus = (event: KeyboardEvent, from: number): void => {
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    const next = names[from + step];
    if (step !== 0 && next !== undefined) {
      event.preventDefault();
      setLastFocused(next.passageId);
      buttons.current.get(next.passageId)?.focus();
    }
  };

  return (
    <YStack
      position="relative"
      w={MARGIN_WIDTH}
      opacity={placed === null || marginBlank ? 0 : 1}
      pointerEvents={marginBlank ? "none" : "box-none"}
      aria-hidden={marginBlank}
      {...(isWeb && { inert: marginBlank })}
    >
      {namedRows.map((row) => (
        <YStack key={row.id} role="group" aria-label="Written by" pointerEvents="box-none">
          {placed?.rules.has(row.id) === true && (
            <YStack
              position="absolute"
              t={placed.rules.get(row.id) ?? 0}
              l={0}
              r={0}
              h={1}
              bg="border-color"
            />
          )}
          {row.names.map((name) => {
            const { passageId, run } = name;
            const picked = passages.find(({ id }) => id === pickedPassageId && run.includes(id));

            return (
              <YStack
                key={passageId}
                position="absolute"
                t={placed?.names.get(passageId) ?? 0}
                l={0}
                r={0}
                onLayout={(event) => {
                  const { height } = event.nativeEvent.layout;
                  setHeights((known) => withHeight(known, passageId, height));
                }}
              >
                <Name
                  {...props}
                  name={name}
                  picked={picked ?? null}
                  passageNumber={passages.findIndex(({ id }) => id === passageId) + 1}
                  isTabStop={tabStop?.passageId === passageId}
                  buttonRef={(node) => {
                    if (node === null) {
                      buttons.current.delete(passageId);
                    } else {
                      buttons.current.set(passageId, node);
                    }
                  }}
                  onNameHeight={(height) => {
                    setNameHeights((known) => withHeight(known, passageId, height));
                  }}
                  onPress={() => {
                    setLastFocused(passageId);
                    if (picked === undefined) {
                      onPick(passageId);
                    } else {
                      onUnpick();
                    }
                  }}
                  onKeyDown={(event) => {
                    moveFocus(
                      event,
                      names.findIndex((other) => other.passageId === passageId),
                    );
                  }}
                />
              </YStack>
            );
          })}
        </YStack>
      ))}
    </YStack>
  );
}

function withHeight(
  known: ReadonlyMap<string, number>,
  passageId: string,
  height: number,
): ReadonlyMap<string, number> {
  return known.get(passageId) === height ? known : new Map(known).set(passageId, height);
}

function Name({
  name: { authorId, authorName, run },
  picked,
  passageNumber,
  isTabStop,
  buttonRef,
  onNameHeight,
  onPress,
  onKeyDown,
  pointedAt,
  onPointAt,
  blocks,
  myUserId,
  onBlockChange,
  onReport,
  now,
}: NameProps) {
  const isPointedAt = run.some((passageId) => pointedAt.includes(passageId));
  const standsOut = picked !== null || isPointedAt;
  const isMe = authorId === myUserId;

  return (
    <YStack items="flex-start">
      <YStack
        w="100%"
        onLayout={(event) => {
          onNameHeight(event.nativeEvent.layout.height);
        }}
      >
        <Button
          ref={buttonRef}
          {...bareButton}
          w="100%"
          minH={NAME_HEIGHT}
          aria-label={`${authorName}, passage ${passageNumber.toString()}`}
          aria-expanded={picked !== null}
          hitSlop={{ top: 8, bottom: 8 }}
          onPress={(event) => {
            event.stopPropagation();
            onPress();
          }}
          {...(isWeb && {
            tabIndex: isTabStop ? 0 : -1,
            onKeyDown,
            onMouseEnter: () => {
              onPointAt(run);
            },
            onMouseLeave: () => {
              onPointAt([]);
            },
          })}
        >
          <Button.Text
            {...smallNoteStyle}
            shrink={1}
            text="left"
            maxFontSizeMultiplier={1.3}
            color={standsOut ? "color" : "muted"}
            fontWeight={standsOut ? "600" : "400"}
          >
            {authorName}
          </Button.Text>
        </Button>
      </YStack>
      {picked !== null && (
        <>
          <Paragraph
            color="muted"
            fontSize={13}
            lineHeight="18px"
            pt={1}
            pb={2}
            maxFontSizeMultiplier={1.3}
          >
            {isMe && "You wrote this\n"}
            {describePassageTime(picked.createdAt, now)}
          </Paragraph>
          <XStack flexWrap="wrap" columnGap={16}>
            {!isMe && picked.authorDeleted !== true && (
              <Button
                {...bareButton}
                minH={isWeb ? "32px touchable:44px" : 44}
                minW={isWeb ? "0px touchable:44px" : 44}
                disabled={blocks.working !== null}
                onPress={(event) => {
                  event.stopPropagation();
                  onBlockChange(picked);
                }}
              >
                <Button.Text {...smallNoteStyle} color="primary" maxFontSizeMultiplier={1.3}>
                  {blocks.blockIdFor(authorId) === null ? "Block" : "Unblock"}
                </Button.Text>
              </Button>
            )}
            {mayReport(picked, myUserId) && (
              <Button
                id={`report-margin-${picked.id}`}
                {...bareButton}
                minH={isWeb ? "32px touchable:44px" : 44}
                minW={isWeb ? "0px touchable:44px" : 44}
                onPress={(event) => {
                  event.stopPropagation();
                  onReport(picked, `report-margin-${picked.id}`);
                }}
              >
                <Button.Text {...smallNoteStyle} color="primary" maxFontSizeMultiplier={1.3}>
                  Report
                </Button.Text>
              </Button>
            )}
          </XStack>
        </>
      )}
    </YStack>
  );
}

const bareButton = {
  variant: "quiet",
  size: "xl",
  px: "0",
  py: "0",
  borderWidth: 0,
  justify: "flex-start",
} as const;
