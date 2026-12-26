import { Button, H3, Paragraph, XStack, YStack } from "tamagui";

import { SUGGESTION_CONSENT_TITLE, type SuggestionsState } from "../../client/logic/suggestions";
import { showInList } from "../../client/platform/platformFocus";
import { primaryButton, quietButton, secondaryButton } from "../shell/buttonStyles";
import { LegalLink } from "../shell/LegalLink";
import { bodyTextStyle, noteStyle, sectionTitleStyle } from "../shell/textStyles";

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
  const continueStyle = inSheet ? primaryButton : secondaryButton;
  const Buttons = inSheet ? YStack : XStack;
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
      <Buttons gap={8} mt={4} {...(!inSheet && { flexWrap: "wrap" })}>
        <Button {...continueStyle} aria-busy={saving} onPress={onContinue}>
          {saving ? "Saving…" : "Continue"}
        </Button>
        <Button {...quietButton} disabled={saving} onPress={onNotNow}>
          Not now
        </Button>
      </Buttons>
      {/* Under the buttons, so that the message pushes neither of them down. */}
      {!largeText && message}
    </YStack>
  );
}
