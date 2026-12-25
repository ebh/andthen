import { Text } from "tamagui";

import { OPENING_HIDDEN_TEXT, REMOVED_PASSAGE_TEXT } from "../../client/logic/blockMessages";
import { hiddenReason, isBlockPending, isOpeningObscured } from "../../client/logic/blocks";
import { useBlocks } from "../../client/hooks/useBlocks";
import { hiddenLabels } from "../../client/platform/platformHiddenLabels";
import { ObscuredPassage } from "../ui-components/custom/ObscuredPassage";

interface OpeningProps {
  text: string;
  /** The user ID of the opening's author: the user may have blocked them. Missing means unknown. */
  authorId: string | undefined;
  /** The reader's own opening is never hidden. */
  isMine: boolean;
  /** A removed opening is gone for every reader, its author too. */
  removed?: boolean | undefined;
  /** Wraps the text in quotation marks. The stand-in carries none. */
  quoted?: boolean;
}

/** A story's opening passage outside the story, or what stands in for it while it is hidden. */
export function Opening({ text, authorId, isMine, removed, quoted = false }: OpeningProps) {
  const blocks = useBlocks();

  if (removed === true) {
    return (
      <ObscuredPassage label={REMOVED_PASSAGE_TEXT} webAccessibleName={REMOVED_PASSAGE_TEXT} />
    );
  }

  if (isOpeningObscured(blocks, authorId, isMine)) {
    if (authorId === undefined) {
      return (
        <ObscuredPassage
          label={OPENING_HIDDEN_TEXT}
          webAccessibleName={hiddenLabels.opening("authorUnknown")}
        />
      );
    }

    const blockId = blocks.blockIdFor(authorId);
    if (isBlockPending(blocks.status, blockId)) {
      return (
        <Text role="status" aria-label="Loading the opening" fontFamily="body" color="muted">
          …
        </Text>
      );
    }

    return (
      <ObscuredPassage
        label={OPENING_HIDDEN_TEXT}
        webAccessibleName={hiddenLabels.opening(hiddenReason(blocks.status, blockId))}
      />
    );
  }

  return quoted ? `“${text}”` : text;
}
