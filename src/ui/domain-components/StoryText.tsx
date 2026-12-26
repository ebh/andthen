import { useMemo, useState } from "react";
import { H2, Paragraph, Text, XStack, YStack, isWeb, useTheme } from "tamagui";

import {
  REMOVED_PASSAGE_TEXT,
  hiddenPassageText,
  onOneLine,
} from "../../client/logic/blockMessages";
import {
  hiddenReason,
  isBlockPending,
  isObscured,
  isRevealed,
  type HiddenReason,
  type RevealedPassages,
} from "../../client/logic/blocks";
import { litColour } from "../../client/logic/litColour";
import { MARGIN_GAP, STORY_COLUMN } from "../../client/logic/storyLayout";
import { storyRows, type StoryRow } from "../../client/logic/storyRows";
import type { BlocksValue } from "../../client/hooks/useBlocks";
import { useFontScale } from "../../client/hooks/useFontScale";
import { useStore } from "../../client/hooks/useStore";
import { hiddenLabels } from "../../client/platform/platformHiddenLabels";
import { textIsSelected } from "../../client/platform/platformTextSelection";
import { pieceId } from "../../client/logic/pieceId";
import type { TextPlaces } from "../../client/platform/platformTextPlaces";
import { createFade } from "../../client/services/fade";
import { reduceMotion } from "../../client/services/reduceMotion";
import type { PassageView } from "../../shared/api";
import { ObscuredPassage, storeAppLabel } from "../ui-components/custom/ObscuredPassage";
import { AuthorMargin } from "./AuthorMargin";

export interface StoryTextProps {
  passages: readonly PassageView[];
  firstNewPassageId: string | null;
  myUserId: string;
  wide: boolean;
  marginBlank: boolean;
  places: TextPlaces;
  blocks: BlocksValue;
  pickedPassageId: string | null;
  onPick: (passageId: string) => void;
  onUnpick: () => void;
  revealedPassages: RevealedPassages;
  onReveal: (passageId: string, blockId: string | null) => void;
  lit: { passageIds: readonly string[]; flashCount: number };
  onBlockChange: (passage: PassageView) => void;
  onReport: (passage: PassageView, openerId: string) => void;
  markRef: (node: unknown) => void;
  onStoreAppLinesPlaced: () => void;
  now: number;
  keepsFieldFocus: boolean;
}

interface RowProps extends StoryTextProps {
  row: StoryRow;
  first: boolean;
  pointedAt: readonly string[];
  onPointAt: (passageIds: readonly string[]) => void;
}

interface PassageProps extends RowProps {
  shown: ShownPassage;
  separated: boolean;
}

type ShownPassage =
  | { type: "text"; passage: PassageView }
  | { type: "waiting"; passage: PassageView }
  | { type: "removed"; passage: PassageView }
  | { type: "hidden"; passage: PassageView; reason: HiddenReason };

const PARAGRAPH_GAP = 32;

export function StoryText(props: StoryTextProps) {
  const { passages, firstNewPassageId, wide, places } = props;
  const rows = useMemo(() => storyRows(passages, firstNewPassageId), [passages, firstNewPassageId]);
  const { bodyRef } = places;
  const [pointedAt, setPointedAt] = useState<readonly string[]>([]);

  return (
    <XStack ref={bodyRef} role="region" aria-label="The story so far" w="100%" gap={MARGIN_GAP}>
      <YStack flex={1} maxW={STORY_COLUMN}>
        {rows.map((row, index) => (
          <Row
            key={row.id}
            {...props}
            row={row}
            first={index === 0}
            pointedAt={pointedAt}
            onPointAt={setPointedAt}
          />
        ))}
      </YStack>
      {wide && (
        <AuthorMargin {...props} rows={rows} pointedAt={pointedAt} onPointAt={setPointedAt} />
      )}
    </XStack>
  );
}

function Row(props: RowProps) {
  const { row, first, wide, places, blocks, myUserId, revealedPassages, markRef } = props;
  const shown = row.passages.map((passage) =>
    isRevealed(revealedPassages, passage.id, blocks.blockIdFor(passage.authorId))
      ? revealedPassage(passage)
      : asShown(passage, blocks, myUserId),
  );

  return (
    <>
      {row.marked && <NewMark wide={wide} markRef={markRef} />}
      <YStack
        mt={first || row.marked || row.continues ? 0 : PARAGRAPH_GAP}
        {...places.rowProps(row.id, props.onStoreAppLinesPlaced)}
      >
        <Paragraph
          render="p"
          fontFamily="story"
          fontSize={wide ? 24 : 20}
          lineHeight={wide ? "36px" : "32px"}
          whiteSpace="pre-wrap"
          {...(isWeb && { dir: "auto" })}
          {...places.paragraphProps(
            row.id,
            shown.map((one) => ({ id: one.passage.id, length: drawnText(one).length })),
            props.onStoreAppLinesPlaced,
          )}
        >
          {shown.map((one, index) => (
            <Passage key={one.passage.id} {...props} shown={one} separated={index > 0} />
          ))}
        </Paragraph>
      </YStack>
    </>
  );
}

function NewMark({ wide, markRef }: { wide: boolean; markRef: (node: unknown) => void }) {
  return (
    <XStack items="center" gap={12} my={wide ? 24 : 20} ref={markRef}>
      <YStack flex={1} h={1} bg="primary" opacity={0.45} />
      <H2 color="primary" fontFamily="body" fontWeight="600" fontSize={13} lineHeight="18px">
        New since you were here
      </H2>
      <YStack flex={1} h={1} bg="primary" opacity={0.45} />
    </XStack>
  );
}

function Passage(props: PassageProps) {
  const { shown, separated, blocks, onReveal } = props;
  const { passage } = shown;
  const textScale = useFontScale();
  const highlight = useTheme().highlight.val;

  return (
    <>
      {separated && " "}
      {shown.type === "waiting" && (
        <Text
          id={pieceId(passage.id)}
          role="status"
          aria-label="Loading the passage"
          fontFamily="body"
          color="muted"
        >
          …
        </Text>
      )}
      {shown.type === "removed" && (
        // Takes focus where the passage would, such as after a jump to it from the list.
        <Text
          id={pieceId(passage.id)}
          tabIndex={-1}
          outlineStyle="none"
          rounded={3}
          bg={litColour(highlight, highlightStrength(props, passage.id))}
        >
          <ObscuredPassage
            label={onOneLine(REMOVED_PASSAGE_TEXT, textScale)}
            webAccessibleName={REMOVED_PASSAGE_TEXT}
          />
        </Text>
      )}
      {shown.type === "hidden" && (
        <ObscuredPassage
          id={pieceId(passage.id)}
          label={onOneLine(hiddenPassageText(passage.authorName, shown.reason), textScale)}
          webAccessibleName={hiddenLabels.passage(passage.authorName, shown.reason)}
          onReveal={() => {
            onReveal(passage.id, blocks.blockIdFor(passage.authorId));
          }}
        />
      )}
      {shown.type === "text" && <PassageText {...props} />}
    </>
  );
}

// A browser otherwise rounds only the ends of a text that runs over several lines.
const ROUNDS_EACH_LINE = { boxDecorationBreak: "clone" } as const;
// A passage can run the other way from the paragraph it continues. A `dir` of its own would hide its
// words from the paragraph, which would then run left to right whatever they are.
const TAKES_ITS_OWN_DIRECTION = { unicodeBidi: "plaintext" } as const;

function PassageText(props: PassageProps) {
  const { shown, wide, lit, pickedPassageId, onPick, onPointAt } = props;
  const { passage } = shown;
  const highlight = useTheme().highlight.val;
  const picked = pickedPassageId === passage.id;

  return (
    <Text
      id={pieceId(passage.id)}
      tabIndex={-1}
      cursor="pointer"
      outlineStyle="none"
      rounded={3}
      {...(isWeb && { style: { ...ROUNDS_EACH_LINE, ...TAKES_ITS_OWN_DIRECTION } })}
      bg={litColour(highlight, highlightStrength(props, passage.id))}
      onPress={(event) => {
        event.stopPropagation();
        if (!textIsSelected()) {
          onPick(passage.id);
        }
      }}
      {...(isWeb && {
        ...(props.keepsFieldFocus && {
          onMouseDown: (event) => {
            event.preventDefault();
          },
        }),
        ...(wide && {
          onMouseEnter: () => {
            onPointAt([passage.id]);
          },
          onMouseLeave: () => {
            onPointAt([]);
          },
        }),
      })}
    >
      {lit.passageIds.includes(passage.id) && !picked ? (
        <LitText key={lit.flashCount}>{passage.text}</LitText>
      ) : (
        passage.text
      )}
    </Text>
  );
}

/** Full for the picked passage, and half under the pointer. */
function highlightStrength({ pickedPassageId, pointedAt }: RowProps, passageId: string): number {
  if (pickedPassageId === passageId) {
    return 1;
  }

  return pointedAt.includes(passageId) ? 0.5 : 0;
}

function LitText({ children }: { children: string }) {
  const still = useStore(reduceMotion);
  const [fade] = useState(() => createFade(still));
  const strength = useStore(fade);
  const highlight = useTheme().highlight.val;

  return (
    <Text
      bg={litColour(highlight, strength)}
      rounded={3}
      {...(isWeb && { style: ROUNDS_EACH_LINE })}
    >
      {children}
    </Text>
  );
}

function asShown(passage: PassageView, blocks: BlocksValue, myUserId: string): ShownPassage {
  if (passage.removed === true) {
    return { type: "removed", passage };
  }

  const { authorId } = passage;
  const blockId = blocks.blockIdFor(authorId);
  if (!isObscured(blocks.status, blockId, authorId === myUserId, blocks.vouchesFor(authorId))) {
    return { type: "text", passage };
  }

  return isBlockPending(blocks.status, blockId)
    ? { type: "waiting", passage }
    : { type: "hidden", passage, reason: hiddenReason(blocks.status, blockId) };
}

function drawnText(shown: ShownPassage): string {
  if (shown.type === "waiting") {
    return "…";
  }
  if (shown.type === "removed") {
    return storeAppLabel(REMOVED_PASSAGE_TEXT);
  }

  return shown.type === "hidden"
    ? storeAppLabel(hiddenPassageText(shown.passage.authorName, shown.reason))
    : shown.passage.text;
}

/** A passage the reader chose to see may have been removed since. */
function revealedPassage(passage: PassageView): ShownPassage {
  return { type: passage.removed === true ? "removed" : "text", passage };
}
