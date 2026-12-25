import { Button, Paragraph, YStack } from "tamagui";

import type { Writing } from "../../client/hooks/useWriting";
import { TextWithLinks } from "../shell/TextWithLinks";
import { textButton, keepsFieldFocus } from "../shell/buttonStyles";
import { noteStyle } from "../shell/textStyles";

interface WritingNotesProps {
  writing: Writing;
  onRestore: () => void;
}

// A note in the bar grows only as far as the button beside it, or it would push what was written
// off a phone's screen.
const IN_BAR = { maxFontSizeMultiplier: 1.6 } as const;

interface WritingNoteProps {
  writing: Pick<Writing, "error" | "turnLost" | "textRefused">;
  /** Names a refusal of what was written, so that its field can point at it. */
  refusalId: string;
  inBar: boolean;
  underField: boolean;
}

export function WritingNote({ writing, refusalId, inBar, underField }: WritingNoteProps) {
  const { error, turnLost, textRefused } = writing;
  const textCap = inBar ? IN_BAR : {};
  if (turnLost !== null) {
    return (
      <Paragraph role="status" {...noteStyle} {...textCap} pb={10}>
        {turnLost}
      </Paragraph>
    );
  }

  return error === null ? null : (
    <Paragraph
      {...(textRefused && { id: refusalId })}
      role="alert"
      {...noteStyle}
      {...textCap}
      {...(underField && { pt: 12 })}
      color="error"
      pb={10}
    >
      <TextWithLinks>{error}</TextWithLinks>
    </Paragraph>
  );
}

export function BringBackWords({ writing, onRestore }: WritingNotesProps) {
  return writing.hasReplacedDraft ? (
    <YStack items="flex-start">
      <Button {...textButton} {...keepsFieldFocus} onPress={onRestore}>
        Bring back your words
      </Button>
    </YStack>
  ) : null;
}
