import type { Ref } from "react";
import { Button, Paragraph, Spinner, YStack, type TamaguiElement } from "tamagui";

import type { SuggestionReport as Report } from "../../client/hooks/useReport";
import type { SuggestionsState } from "../../client/logic/suggestions";
import type { ReportReason } from "../../shared/api";
import { TextWithLinks } from "../shell/TextWithLinks";
import { secondaryButton, textButton } from "../shell/buttonStyles";
import { noteStyle } from "../shell/textStyles";
import { SuggestionReport } from "./SuggestionReport";

/** The line above the list, or in its place: where focus goes once a suggestion has been reported. */
export const SUGGESTIONS_TOP_ID = "suggestions-top";

interface SuggestionListProps {
  state: Exclude<SuggestionsState, { type: "consent" }>;
  draft: string;
  inSheet: boolean;
  onPick: (text: string) => void;
  onRetry: () => void;
  reporting: {
    report: Report | null;
    stepRef: Ref<TamaguiElement>;
    onOpen: (suggestion: string, openerId: string) => void;
    onBack: (openerId: string) => void;
    onChoose: (reason: ReportReason) => void;
  };
}

export function SuggestionList({
  state,
  draft,
  inSheet,
  onPick,
  onRetry,
  reporting,
}: SuggestionListProps) {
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

  const { report } = reporting;
  if (report !== null) {
    return (
      <SuggestionReport
        report={report}
        stepRef={reporting.stepRef}
        onBack={() => {
          reporting.onBack(report.openerId);
        }}
        onChoose={reporting.onChoose}
      />
    );
  }
  if (state.suggestions.length === 0) {
    return (
      <YStack gap={10} items="flex-start">
        <Paragraph
          id={SUGGESTIONS_TOP_ID}
          tabIndex={-1}
          outlineStyle="none"
          color="muted"
          fontSize={16}
          lineHeight="24px"
        >
          No suggestions left.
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
      <Paragraph
        id={SUGGESTIONS_TOP_ID}
        tabIndex={-1}
        outlineStyle="none"
        color="muted"
        fontSize={16}
        lineHeight="24px"
      >
        {pickingLine(state.suggestions.length, typed === "")}
      </Paragraph>
      <YStack role="list" aria-label="Suggestions">
        {state.suggestions.map((suggestion, index) => (
          <YStack key={`${index.toString()}:${suggestion}`} role="listitem">
            <Button
              size="xl"
              variant="outlined"
              h="auto"
              mt={index === 0 ? 12 : 4}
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
            <Button
              {...textButton}
              id={reportButtonId(suggestion)}
              self="flex-end"
              minH={44}
              py={0}
              px={10}
              color="muted"
              fontSize={14}
              fontWeight="400"
              textProps={{ fontWeight: "400" }}
              aria-label={`Report suggestion ${(index + 1).toString()}`}
              onPress={() => {
                reporting.onOpen(suggestion, reportButtonId(suggestion));
              }}
            >
              Report
            </Button>
          </YStack>
        ))}
      </YStack>
    </YStack>
  );
}

function reportButtonId(suggestion: string): string {
  return `report-suggestion-${suggestion.replaceAll(/\s/g, "-")}`;
}

function pickingLine(count: number, isEmpty: boolean): string {
  if (isEmpty) {
    const pick = count === 1 ? "Use this" : "Pick one";

    return `${pick} to start your passage. You can change it before you add it.`;
  }
  const picking = count === 1 ? "Using this" : "Picking one";

  return `${picking} replaces your words. You can bring them back.`;
}
