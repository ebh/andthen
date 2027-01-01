import { useState } from "react";
import type { LayoutChangeEvent } from "react-native";
import { Button, H3, Paragraph, XStack, YStack } from "tamagui";

import { useFontScale } from "../../client/hooks/useFontScale";
import { useIgnoreEarlyPress } from "../../client/hooks/useIgnoreEarlyPress";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { SUGGESTION_CONSENT_TITLE, type SuggestionsState } from "../../client/logic/suggestions";
import { showInList } from "../../client/platform/platformFocus";
import {
  answerButtonLayout,
  buttonTextStyle,
  primaryButton,
  quietButton,
  secondaryButton,
} from "../shell/buttonStyles";
import { LegalLink } from "../shell/LegalLink";
import { bodyTextStyle, noteStyle, sectionTitleStyle } from "../shell/textStyles";
import { useHeldLabelWidth } from "../shell/useHeldLabelWidth";

/** A button label taller than this at the normal text size has taken a second line. */
const TWO_LINES = 30;

interface SuggestionConsentProps {
  consent: Extract<SuggestionsState, { type: "consent" }>;
  inSheet: boolean;
  largeText: boolean;
  onContinue: () => void;
  onNotNow: () => void;
}

/** What is sent for suggestions, said before the first of them, with the choice to send it. */
export function SuggestionConsent({
  consent,
  inSheet,
  largeText,
  onContinue,
  onNotNow,
}: SuggestionConsentProps) {
  const { saving, error } = consent;
  const ignoreEarly = useIgnoreEarlyPress();
  const heldLabelWidth = useHeldLabelWidth(saving);
  const phone = useStoryLayout().kind === "phone";
  const fontScale = useFontScale();
  // iOS breaks a word that is wider than its button, so a label that takes a second line gives
  // each answer the whole row. A browser's row wraps by itself.
  const [brokenAt, setBrokenAt] = useState<number | null>(null);
  const layout =
    brokenAt === fontScale
      ? ({ ...answerButtonLayout(false), w: "100%" } as const)
      : answerButtonLayout(phone);
  const labelLaidOut = ({ nativeEvent }: LayoutChangeEvent) => {
    if (nativeEvent.layout.height > TWO_LINES * fontScale) {
      setBrokenAt(fontScale);
    }
  };
  const continueStyle = inSheet ? primaryButton : secondaryButton;
  const message = error !== null && (
    <Paragraph ref={showInList} role="alert" {...noteStyle} color="error">
      {error}
    </Paragraph>
  );

  return (
    <YStack gap={10} pt={8}>
      <H3 {...sectionTitleStyle} fontSize={19} lineHeight="26px">
        {SUGGESTION_CONSENT_TITLE}
      </H3>
      <Paragraph {...bodyTextStyle}>
        When you ask for suggestions, recent text from the story, including other writers’ passages,
        goes to an AI model run by Cloudflare. This covers all your stories.
      </Paragraph>
      <Paragraph {...bodyTextStyle}>
        No display names are sent, and we don’t keep a copy of what we send. A suggestion is stored
        only if you add it to the story or report it.
      </Paragraph>
      <Paragraph {...noteStyle} color="muted">
        The <LegalLink id="privacy-policy" label="privacy policy" inline /> says more.
      </Paragraph>
      {/* At large text the space under the buttons can be off the screen. */}
      {largeText && message}
      <XStack gap={8} mt={4} flexWrap="wrap">
        <Button {...continueStyle} {...layout} aria-busy={saving} onPress={ignoreEarly(onContinue)}>
          <YStack
            items="center"
            {...heldLabelWidth}
            onLayout={(event) => {
              heldLabelWidth.onLayout(event);
              labelLaidOut(event);
            }}
          >
            <Button.Text {...buttonTextStyle} color={continueStyle.color}>
              {saving ? "Saving…" : "Continue"}
            </Button.Text>
          </YStack>
        </Button>
        <Button {...quietButton} {...layout} disabled={saving} onPress={onNotNow}>
          <YStack onLayout={labelLaidOut}>
            <Button.Text {...buttonTextStyle} color={quietButton.color}>
              Not now
            </Button.Text>
          </YStack>
        </Button>
      </XStack>
      {/* Under the buttons, so that the message pushes neither of them down. */}
      {!largeText && message}
    </YStack>
  );
}
