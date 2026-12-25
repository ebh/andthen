import { Anchor, H3, Paragraph, YStack, isWeb } from "tamagui";

import { bodyTextStyle, linkStyle, sectionTitleStyle } from "../shell/textStyles";

/** Apple's page on removing an app from an Apple Account. */
const APPLE_HELP = "https://support.apple.com/en-us/102571";

// A non-breaking space, so that the name never wraps.
const APP_NAME = "And\u00A0then";

const STILL_LISTED = `Your Apple Account may still list “${APP_NAME}”, and only you can remove it.`;

const APPLE_STEPS = [
  `On iPhone or iPad, open Settings and tap your name. Tap Sign in with Apple, choose “${APP_NAME}”, and tap Delete.`,
  `On the web, go to account.apple.com. Open Sign-In & Security, choose Sign in with Apple, and remove “${APP_NAME}”.`,
];

/** How someone who signed in with Apple removes the app there, which only they can do. */
export function AppleSteps({ accountDeleted }: { accountDeleted: boolean }) {
  const first = accountDeleted
    ? `Your account here is already deleted. ${STILL_LISTED}`
    : STILL_LISTED;

  return (
    <YStack mt="3" gap="3" items="flex-start">
      <H3 {...sectionTitleStyle}>{`Remove ${APP_NAME} from your Apple Account`}</H3>
      {[first, ...APPLE_STEPS].map((step) => (
        <Paragraph key={step} {...bodyTextStyle}>
          {step}
        </Paragraph>
      ))}
      <Anchor
        href={APPLE_HELP}
        {...linkStyle}
        {...(isWeb && { target: "_blank", rel: "noopener noreferrer" })}
      >
        Apple’s help page
      </Anchor>
    </YStack>
  );
}
