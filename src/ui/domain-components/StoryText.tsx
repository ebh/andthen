import { useRef, useState } from "react";
import { Paragraph, Text, type TamaguiTextElement, YStack, styled, useMedia } from "tamagui";

import {
  highlightedAuthor,
  isSameAuthor,
  togglePin,
  uniqueAuthors,
  type AuthorInParagraph,
} from "../../client/logic/authorHighlight";
import { blocksNotice } from "../../client/logic/blockMessages";
import {
  hiddenReason,
  isBlockPending,
  isObscured,
  revealFor,
  type Reveal,
} from "../../client/logic/blocks";
import { blockOffer } from "../../client/logic/storyRules";
import { useBlocks, type BlocksValue } from "../../client/hooks/useBlocks";
import { updateThen } from "../../client/platform/platformCommit";
import { hiddenLabels } from "../../client/platform/platformHiddenLabels";
import type { PassageView } from "../../shared/api";
import { groupParagraphs } from "../../shared/paragraphs";
import { AuthorMenu } from "./AuthorMenu";
import { BlocksLoadFailure } from "./BlocksLoadFailure";
import { ObscuredPassage } from "../ui-components/custom/ObscuredPassage";

interface StoryTextProps {
  passages: readonly PassageView[];
  /** The viewer's user ID: their own passages are never obscured, and the menu never offers to block them. */
  myUserId: string;
  /** Margin authors are always shown from `md` up; below it they show only when this is true. */
  showAuthors: boolean;
}

interface ParagraphViewProps {
  myUserId: string;
  blocks: BlocksValue;
  turns: readonly PassageView[];
  paragraph: number;
  showAuthors: boolean;
  highlighted: AuthorInParagraph | null;
  pinned: AuthorInParagraph | null;
  onPreview: (author: AuthorInParagraph | null) => void;
  onTogglePin: (author: AuthorInParagraph) => void;
}

const StoryParagraph = styled(Paragraph, { render: "p" });

const HighlightedTurn = styled(Text, { render: "mark", bg: "highlight", color: "color" });

/**
 * The story as paragraphs, oldest first. Authors are there for accountability, not reading, so
 * they stay out of the prose: each paragraph lists its authors once in a margin beside it from
 * `md` up, and behind a toggle below it, where there is no room for a margin. Pointing at an
 * author highlights their turns in the paragraph: hovering with a mouse or keyboard focus
 * previews it, and the author's menu pins it until the next pin. The menu also blocks and unblocks
 * the author; a blocked author's passages show as obscured stand-ins, and an author whose block is
 * not known yet shows as "…" until it is. Text is rendered as plain text.
 */
export function StoryText({ passages, myUserId, showAuthors }: StoryTextProps) {
  const media = useMedia();
  const blocks = useBlocks();
  const [previewed, setPreviewed] = useState<AuthorInParagraph | null>(null);
  const [pinned, setPinned] = useState<AuthorInParagraph | null>(null);

  // A pin belongs to one showing of the authors: turning them off drops it.
  const [authorsWereShown, setAuthorsWereShown] = useState(showAuthors);
  if (authorsWereShown !== showAuthors) {
    setAuthorsWereShown(showAuthors);
    if (!showAuthors) {
      setPinned(null);
    }
  }

  const pressAuthor = (author: AuthorInParagraph): void => {
    setPinned(togglePin(pinned, author));
  };

  return (
    <YStack gap="4">
      <BlocksNotice blocks={blocks} />
      <BlocksLoadFailure hidesText={passages.some(({ authorId }) => authorId !== myUserId)} />
      <YStack role="region" aria-label="The story so far" gap="8">
        {groupParagraphs(passages).map((turns, paragraph) => (
          <ParagraphView
            key={turns[0]?.id}
            myUserId={myUserId}
            blocks={blocks}
            turns={turns}
            paragraph={paragraph}
            showAuthors={media.md || showAuthors}
            highlighted={highlightedAuthor(previewed, pinned)}
            pinned={pinned}
            onPreview={setPreviewed}
            onTogglePin={pressAuthor}
          />
        ))}
      </YStack>
    </YStack>
  );
}

function BlocksNotice({ blocks }: { blocks: BlocksValue }) {
  // One row for the whole story, across the full column so a message wraps as little as possible.
  // Both regions are always mounted and keep their role, because a screen reader skips text that
  // arrives in the same render as a role change. At most one has text, and the messages fit one
  // row, so the row holds its height and the story does not move.
  const { progress, failure } = blocksNotice(blocks);

  return (
    <YStack minH="6">
      <Paragraph role="status" color="muted">
        {progress}
      </Paragraph>
      <Paragraph role="alert" color="error">
        {failure}
      </Paragraph>
    </YStack>
  );
}

function ParagraphView({
  myUserId,
  blocks,
  turns,
  paragraph,
  showAuthors,
  highlighted,
  pinned,
  onPreview,
  onTogglePin,
}: ParagraphViewProps) {
  // Read here, not inside the author branch, because Tamagui tracks only the media keys a component reads.
  const { hoverable } = useMedia();

  return (
    <YStack flexDirection="column-reverse md:row" gap="2 md:8" items="stretch md:flex-start">
      <StoryParagraph
        flex="md:3"
        maxW="md:passage"
        fontFamily="story"
        fontSize="xl md:2xl"
        lineHeight="2xl md:3xl"
        whiteSpace="pre-wrap"
      >
        {turns.map((turn, index) => (
          <Turn
            key={turn.id}
            turn={turn}
            myUserId={myUserId}
            blocks={blocks}
            separated={index > 0}
            highlighted={isSameAuthor(highlighted, { paragraph, authorId: turn.authorId })}
          />
        ))}
      </StoryParagraph>
      {showAuthors && (
        <YStack
          role="list"
          flex="md:1"
          maxW="md:36"
          flexDirection="row md:column"
          flexWrap="wrap"
          columnGap="4"
          borderTopWidth="0 md:1"
          borderColor="border-color"
        >
          {uniqueAuthors(turns).map(({ authorId, authorName }) => {
            const author = { paragraph, authorId };
            const offer = blockOffer({
              authorId,
              authorName,
              myUserId,
              blockId: blocks.blockIdFor(authorId),
            });

            return (
              <YStack key={authorId} role="listitem" items="flex-start">
                <AuthorMenu
                  name={authorName}
                  offer={offer}
                  busy={blocks.working !== null}
                  onBlockChange={(action) => {
                    void blocks.change(action, authorId);
                  }}
                  highlighted={isSameAuthor(highlighted, author)}
                  pinned={isSameAuthor(pinned, author)}
                  hoverable={hoverable}
                  onPreview={(on) => {
                    onPreview(on ? author : null);
                  }}
                  onTogglePin={() => {
                    onTogglePin(author);
                  }}
                />
              </YStack>
            );
          })}
        </YStack>
      )}
    </YStack>
  );
}

function Turn({
  turn,
  myUserId,
  blocks,
  separated,
  highlighted,
}: {
  turn: PassageView;
  myUserId: string;
  blocks: BlocksValue;
  separated: boolean;
  highlighted: boolean;
}) {
  const blockId = blocks.blockIdFor(turn.authorId);
  const [stored, setReveal] = useState<Reveal>({ blockId, shown: false });
  const revealedText = useRef<TamaguiTextElement>(null);

  const reveal = revealFor(stored, blockId);
  if (reveal !== stored) {
    setReveal(reveal);
  }
  const { shown } = reveal;

  // Pressing the stand-in removes the focused element; the text that replaces it takes the focus.
  const showText = (): void => {
    updateThen(
      () => {
        setReveal({ blockId, shown: true });
      },
      () => revealedText.current?.focus(),
    );
  };

  const text = shown ? { ref: revealedText, tabIndex: -1 } : {};

  return (
    <>
      {separated && " "}
      {!shown &&
      isObscured(
        blocks.status,
        blockId,
        turn.authorId === myUserId,
        blocks.vouchesFor(turn.authorId),
      ) ? (
        isBlockPending(blocks.status, blockId) ? (
          <Text role="status" aria-label="Loading the passage" color="muted">
            …
          </Text>
        ) : (
          <ObscuredPassage
            text={turn.text}
            label={hiddenLabels.passage(turn.authorName, hiddenReason(blocks.status, blockId))}
            onReveal={showText}
          />
        )
      ) : highlighted ? (
        <HighlightedTurn {...text}>{turn.text}</HighlightedTurn>
      ) : (
        <Text {...text}>{turn.text}</Text>
      )}
    </>
  );
}
