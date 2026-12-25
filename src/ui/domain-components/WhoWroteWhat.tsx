import { useRef, type ComponentRef } from "react";
import { useWindowDimensions, type LayoutRectangle } from "react-native";
import { Button, Paragraph, ScrollView, XStack, YStack } from "tamagui";

import {
  hiddenReason,
  isBlockPending,
  isObscured,
  isRevealed,
  type RevealedPassages,
} from "../../client/logic/blocks";
import { REMOVED_PASSAGE_TEXT } from "../../client/logic/blockMessages";
import { describePassageTime } from "../../client/logic/passageTime";
import type { PanelPlace } from "../../client/logic/storyLayout";
import { authorsOf } from "../../client/logic/storyRows";
import { isolated } from "../../client/logic/turnSummary";
import { showInList } from "../../client/platform/platformFocus";
import { useFontScale } from "../../client/hooks/useFontScale";
import type { BlocksValue } from "../../client/hooks/useBlocks";
import type { PassageView } from "../../shared/api";
import { textButton } from "../shell/buttonStyles";
import { ChoicePicker } from "../shell/ChoicePicker";
import { RowGroup } from "../shell/RowGroup";

interface WriterFilterProps {
  passages: readonly PassageView[];
  myUserId: string;
  writer: string | null;
  onWriterChange: (userId: string | null) => void;
  wraps?: boolean;
}

interface PassageListProps extends WriterFilterProps {
  blocks: BlocksValue;
  revealedPassages: RevealedPassages;
  now: number;
  pickedPassageId: string | null;
  panel: PanelPlace | null;
  onJump: (passage: PassageView) => void;
  onBlockChange: (passage: PassageView) => void;
}

const MOST_BUTTONS = 6;
const EVERYONE = "everyone";
const LONGEST_NAME = 220;
const SHEET_EDGES = 40;

export function WriterFilter({
  passages,
  myUserId,
  writer,
  onWriterChange,
  wraps = false,
}: WriterFilterProps) {
  const textScale = useFontScale();
  const { width: screenWidth } = useWindowDimensions();
  const row = useRef<ComponentRef<typeof ScrollView>>(null);
  const width = useRef(0);
  const places = useRef(new Map<string | null, LayoutRectangle>());
  const writers = authorsOf(passages).map(({ authorId, authorName }) => ({
    userId: authorId,
    label: authorId === myUserId ? "You" : isolated(authorName),
  }));
  if (writers.length > MOST_BUTTONS) {
    return (
      <YStack mt={8} mb={6}>
        <ChoicePicker
          label="Show passages by"
          choices={[
            { value: EVERYONE, label: "Everyone" },
            ...writers.map(({ userId, label }) => ({ value: userId, label })),
          ]}
          chosen={writer ?? EVERYONE}
          onChoose={(value) => {
            onWriterChange(value === EVERYONE ? null : value);
          }}
        />
      </YStack>
    );
  }

  const centreButton = (button: LayoutRectangle | undefined): void => {
    if (button !== undefined) {
      row.current?.scrollTo({ x: button.x - (width.current - button.width) / 2 });
    }
  };
  const buttons = [{ userId: null, label: "Everyone" }, ...writers].map(({ userId, label }) => {
    const chosen = userId === writer;

    return (
      <YStack
        key={userId ?? EVERYONE}
        onLayout={(event) => {
          places.current.set(userId, event.nativeEvent.layout);
        }}
      >
        <Button
          size="xl"
          variant="outlined"
          h="auto"
          minH={wraps ? "34px touchable:44px" : 44}
          maxW={Math.min(LONGEST_NAME * textScale, screenWidth - SHEET_EDGES)}
          px={wraps ? 12 : 16}
          py={wraps ? 5 : 8}
          rounded={22}
          borderColor={chosen ? "color" : "border-color"}
          bg={chosen ? "color hover:color" : "transparent"}
          aria-pressed={chosen}
          onPress={() => {
            onWriterChange(userId);
            centreButton(places.current.get(userId));
          }}
        >
          <Button.Text
            numberOfLines={1}
            fontSize={wraps ? 15 : 16}
            lineHeight="20px"
            fontWeight="400"
            color={chosen ? "on-color" : "color"}
          >
            {label}
          </Button.Text>
        </Button>
      </YStack>
    );
  });

  return wraps ? (
    <XStack role="group" aria-label="Writers" flexWrap="wrap" gap={8} py={8}>
      {buttons}
    </XStack>
  ) : (
    <ScrollView
      ref={row}
      onLayout={(event) => {
        width.current = event.nativeEvent.layout.width;
      }}
      horizontal
      showsHorizontalScrollIndicator={false}
      grow={0}
      mx={-20}
      contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 10, gap: 8 }}
      role="group"
      aria-label="Writers"
    >
      {buttons}
    </ScrollView>
  );
}

export function listedId(passageId: string): string {
  return `listed-${passageId}`;
}

export function PassageList(props: PassageListProps) {
  const { passages, myUserId, writer, blocks, pickedPassageId, panel, onBlockChange } = props;
  const listed = passages.filter(({ authorId }) => writer === null || authorId === writer);
  const [first] = listed;
  const offersWriterBlock = writer !== null && writer !== myUserId;

  return (
    <YStack gap={4} pt={offersWriterBlock ? 3 : 9} pb={8}>
      {offersWriterBlock && first !== undefined && (
        <BlockButton passage={first} blocks={blocks} onPress={onBlockChange} />
      )}
      <RowGroup>
        {listed.map((passage) => {
          const picked = passage.id === pickedPassageId;
          const offersBlock =
            picked && writer === null && passage.authorId !== myUserId && panel !== "beside";

          return (
            <YStack key={passage.id} bg={picked ? "highlight" : "transparent"}>
              <PassageRow {...props} passage={passage} picked={picked} />
              {offersBlock && (
                <YStack pl={14}>
                  <BlockButton passage={passage} blocks={blocks} onPress={onBlockChange} />
                </YStack>
              )}
            </YStack>
          );
        })}
      </RowGroup>
    </YStack>
  );
}

function PassageRow({
  passage,
  picked,
  myUserId,
  blocks,
  revealedPassages,
  now,
  panel,
  onJump,
}: PassageListProps & { passage: PassageView; picked: boolean }) {
  const { id, authorId, authorName, text, createdAt } = passage;
  const blockId = blocks.blockIdFor(authorId);
  const removed = passage.removed === true;
  const hidden =
    !removed &&
    !isRevealed(revealedPassages, id, blockId) &&
    isObscured(blocks.status, blockId, authorId === myUserId, blocks.vouchesFor(authorId));
  const waiting = hidden && isBlockPending(blocks.status, blockId);
  const standIn = waiting
    ? "…"
    : hiddenReason(blocks.status, blockId) === "blocked"
      ? "Hidden because you blocked them"
      : "Hidden passage";
  const shown = useRef(false);
  const narrow = panel !== null;

  return (
    <Button
      id={listedId(id)}
      ref={(node) => {
        if (picked && !shown.current && node !== null) {
          showInList(node);
        }
        shown.current = picked;
      }}
      size="xl"
      variant="quiet"
      h="auto"
      minH={48}
      px={narrow ? 10 : 14}
      py={narrow ? 9 : 10}
      rounded={0}
      borderWidth={0}
      justify="flex-start"
      {...(picked && { "aria-current": true })}
      onPress={() => {
        onJump(passage);
      }}
    >
      <YStack flex={1}>
        <Paragraph color="muted" fontSize={14} lineHeight="19px">
          {authorId === myUserId ? "You" : isolated(authorName)} ·{" "}
          {describePassageTime(createdAt, now)}
        </Paragraph>
        <Paragraph
          fontFamily={hidden ? "body" : "story"}
          fontSize={hidden ? 15 : narrow ? 16 : 17}
          lineHeight={narrow ? "23px" : "25px"}
          numberOfLines={2}
          {...(waiting && { "aria-label": "Loading the passage" })}
          {...(removed && { color: "muted" })}
        >
          {removed ? REMOVED_PASSAGE_TEXT : hidden ? standIn : text}
        </Paragraph>
      </YStack>
    </Button>
  );
}

function BlockButton({
  passage,
  blocks,
  onPress,
}: {
  passage: PassageView;
  blocks: BlocksValue;
  onPress: (passage: PassageView) => void;
}) {
  const blocked = blocks.blockIdFor(passage.authorId) !== null;
  const { working } = blocks;

  return (
    <YStack items="flex-start">
      <Button
        {...textButton}
        aria-busy={working !== null}
        onPress={() => {
          if (working === null) {
            onPress(passage);
          }
        }}
      >
        {working ?? `${blocked ? "Unblock" : "Block"} ${isolated(passage.authorName)}`}
      </Button>
    </YStack>
  );
}
