import { useRouter } from "expo-router";
import { useState } from "react";
import { Button, H2, Paragraph, isWeb } from "tamagui";

import { focusOrAnnounce } from "../../client/platform/platformFocus";
import { AppleSteps } from "../domain-components/AppleSteps";
import { DOCKED_BUTTON_TEXT, buttonTextStyle, secondaryButton } from "../shell/buttonStyles";
import { SimplePage } from "../shell/SimplePage";
import { bodyTextStyle, pageTitleStyle } from "../shell/textStyles";

const ACCOUNT_DELETED = "Your account is deleted";

const DATA_DELETED = "Your data is deleted";

/**
 * How long the way home ignores a press. It can come up under the finger of someone still pressing
 * the button that deletes, who would then never see that it was done.
 */
export const HOLD_MS = 500;

/** What the settings page shows after a deletion, until the person leaves it. */
export function DataDeleted({ account, apple }: { account: boolean; apple: boolean }) {
  const router = useRouter();
  const [shownAt] = useState(() => Date.now());

  return (
    <SimplePage
      // Its button is the way home, and a store app's header has a way back too.
      alone={isWeb}
      action={
        <Button
          {...secondaryButton}
          onPress={() => {
            if (Date.now() - shownAt >= HOLD_MS) {
              router.dismissTo("/");
            }
          }}
        >
          <Button.Text {...DOCKED_BUTTON_TEXT} {...buttonTextStyle} color="color" text="center">
            Go to the home page
          </Button.Text>
        </Button>
      }
    >
      <H2
        ref={account ? sayAccountDeleted : sayDataDeleted}
        tabIndex={-1}
        outlineStyle="none"
        {...pageTitleStyle}
      >
        {account ? ACCOUNT_DELETED : DATA_DELETED}
      </H2>
      <Paragraph {...bodyTextStyle}>
        You’ve left every story, and your passages are gone from them. Reports by you or about your
        passages may be kept.
      </Paragraph>
      {!account && (
        <Paragraph {...bodyTextStyle}>
          This covers this device only. If you used another phone or browser, delete your data there
          too. If you have an account, sign in to delete it.
        </Paragraph>
      )}
      {apple && <AppleSteps />}
    </SimplePage>
  );
}

// Outside the component, so that each runs once and not on each render.
function sayAccountDeleted(heading: unknown): void {
  focusOrAnnounce(heading, ACCOUNT_DELETED);
}

function sayDataDeleted(heading: unknown): void {
  focusOrAnnounce(heading, DATA_DELETED);
}
