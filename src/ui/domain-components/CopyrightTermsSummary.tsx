import { Paragraph, YStack } from "tamagui";

import { COPYRIGHT_TERMS_ID } from "../../shared/legalDocuments";
import { LegalLink } from "../shell/LegalLink";
import { noteStyle } from "../shell/textStyles";

/**
 * What a writer accepts by starting, joining or rejoining a story. It goes with that button, so it
 * stays in sight where the button is docked. `ruled` sets it apart from a form above it.
 */
export function CopyrightTermsSummary({ ruled = false }: { ruled?: boolean }) {
  return (
    <YStack w="100%" {...(ruled && { mt: "2", pt: "4", borderTopWidth: 1, borderColor: "soft" })}>
      <Paragraph {...noteStyle} color="muted">
        You agree to the <LegalLink id={COPYRIGHT_TERMS_ID} label="copyright terms" inline />: you
        keep the copyright in what you write, and every writer in this story, now or later, may use
        and publish all of it, even after you leave.
      </Paragraph>
    </YStack>
  );
}
