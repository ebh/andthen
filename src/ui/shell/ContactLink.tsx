import { Anchor, Paragraph, YStack } from "tamagui";

import { CONTACT_EMAIL } from "../../client/logic/support";
import { noteStyle } from "./textStyles";

/** Published contact details: shown without signing in, and opens a new message in the mail app. */
export function ContactLink({ inline = false }: { inline?: boolean }) {
  return (
    <YStack
      items="flex-start"
      {...(inline && { flexDirection: "row", flexWrap: "wrap", columnGap: "3" })}
    >
      <Paragraph {...noteStyle} color="muted">
        Questions or feedback?
      </Paragraph>
      <Anchor
        href={`mailto:${CONTACT_EMAIL}`}
        {...noteStyle}
        color="primary"
        textDecorationLine="underline"
        py="native:3"
      >
        {CONTACT_EMAIL}
      </Anchor>
    </YStack>
  );
}
