import { Button, Paragraph, Spinner, YStack } from "tamagui";

import type { SuggestionsState } from "../../client/logic/suggestions";
import { TextWithLinks } from "../shell/TextWithLinks";
import { secondaryButton } from "../shell/buttonStyles";
import { noteStyle } from "../shell/textStyles";

interface SuggestionListProps {
  state: SuggestionsState;
  draft: string;
  inSheet: boolean;
  onPick: (text: string) => void;
  onRetry: () => void;
}

export function SuggestionList({ state, draft, inSheet, onPick, onRetry }: SuggestionListProps) {
  if (state.type === "idle") {
    return null;
  }
  if (state.type === "loading") {
    return (
      <YStack gap={14} items="flex-start">
        <Paragraph color="muted">Suggesting…</Paragraph>
        <Spinner color="primary" />
      </YStack>
    );
  }
  if (state.type === "failed") {
    return (
      <YStack gap={10} items="flex-start">
        <Paragraph role="alert" color="error" {...noteStyle}>
          <TextWithLinks>{state.message}</TextWithLinks>
        </Paragraph>
        <Button {...secondaryButton} onPress={onRetry}>
          Try again
        </Button>
      </YStack>
    );
  }

  const typed = draft.trim();

  return (
    <YStack>
      {typed !== "" && inSheet && (
        <YStack mt={6} mb={10}>
          <Paragraph color="muted" fontSize={14} lineHeight="20px">
            You wrote
          </Paragraph>
          <Paragraph fontFamily="story" fontSize={17} lineHeight="25px">
            {typed}
          </Paragraph>
        </YStack>
      )}
      <Paragraph color="muted" fontSize={16} lineHeight="24px">
        {pickingLine(state.suggestions.length, typed === "")}
      </Paragraph>
      <YStack role="list" aria-label="Suggestions">
        {state.suggestions.map((suggestion, index) => (
          <YStack key={`${index.toString()}:${suggestion}`} role="listitem">
            <Button
              size="xl"
              variant="outlined"
              h="auto"
              mt={12}
              px={16}
              py={14}
              rounded={12}
              bg={inSheet ? "group hover:group" : "transparent hover:transparent"}
              borderColor="border-color hover:primary"
              justify="flex-start"
              onPress={() => {
                onPick(suggestion);
              }}
            >
              <Paragraph flex={1} fontFamily="story" fontSize={18} lineHeight="27px">
                {suggestion}
              </Paragraph>
            </Button>
          </YStack>
        ))}
      </YStack>
    </YStack>
  );
}

function pickingLine(count: number, isEmpty: boolean): string {
  if (isEmpty) {
    const pick = count === 1 ? "Use this" : "Pick one";

    return `${pick} to start your passage. You can change it before you add it.`;
  }
  const picking = count === 1 ? "Using this" : "Picking one";

  return `${picking} replaces your words. You can bring them back.`;
}
