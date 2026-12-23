import { hiddenReason, isOpeningObscured } from "../../client/logic/blocks";
import { useBlocks } from "../../client/hooks/useBlocks";
import { hiddenLabels } from "../../client/platform/platformHiddenLabels";
import { ObscuredPassage } from "../ui-components/custom/ObscuredPassage";

interface OpeningProps {
  text: string;
  /** The user ID of the opening's author: the user may have blocked them. Missing means unknown. */
  authorId: string | undefined;
  /** Wraps the text in quotation marks. The stand-in carries none. */
  quoted?: boolean;
}

/** A story's opening passage outside the story, or an obscured stand-in when its author is blocked. */
export function Opening({ text, authorId, quoted = false }: OpeningProps) {
  const blocks = useBlocks();

  if (isOpeningObscured(blocks, authorId)) {
    const reason =
      authorId === undefined
        ? "authorUnknown"
        : hiddenReason(blocks.status, blocks.blockIdFor(authorId));

    return <ObscuredPassage text={text} label={hiddenLabels.opening(reason)} />;
  }

  return quoted ? `“${text}”` : text;
}
