import { Button, Paragraph, YStack } from "tamagui";

import type { Writing } from "../../client/hooks/useWriting";
import { textButton, keepsFieldFocus } from "../shell/buttonStyles";
import { noteStyle } from "../shell/textStyles";

interface WritingNotesProps {
  writing: Writing;
  onRestore: () => void;
}

export function WritingNote({ writing }: { writing: Writing }) {
  const { error, turnLost } = writing;
  if (turnLost !== null) {
    return (
      <Paragraph role="status" {...noteStyle} pb={10}>
        {turnLost}
      </Paragraph>
    );
  }

  return error === null ? null : (
    <Paragraph role="alert" {...noteStyle} color="error" pb={10}>
      {error}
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
