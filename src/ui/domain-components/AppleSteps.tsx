import { Anchor, H3, Paragraph, YStack, isWeb } from "tamagui";

import { APPLE_HELP, APPLE_STEPS, APPLE_STEPS_TITLE } from "../../client/logic/appleSteps";
import { bodyTextStyle, linkStyle, sectionTitleStyle } from "../shell/textStyles";

const [STILL_LISTED, ...STEPS] = APPLE_STEPS;

/** How someone whose account is deleted, and who signed in with Apple, removes the app there. */
export function AppleSteps() {
  return (
    <YStack mt="3" gap="3" items="flex-start">
      <H3 {...sectionTitleStyle}>{APPLE_STEPS_TITLE}</H3>
      {[`Your account here is already deleted. ${STILL_LISTED}`, ...STEPS].map((step) => (
        <Paragraph key={step} {...bodyTextStyle}>
          {step}
        </Paragraph>
      ))}
      <Anchor
        href={APPLE_HELP.href}
        {...linkStyle}
        {...(isWeb && { target: "_blank", rel: "noopener noreferrer" })}
      >
        {APPLE_HELP.label}
      </Anchor>
    </YStack>
  );
}
