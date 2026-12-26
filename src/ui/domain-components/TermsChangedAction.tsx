import type { ReactNode } from "react";
import { Paragraph, XStack } from "tamagui";

import {
  TERMS_CHANGED,
  UPDATE_LABEL,
  UPDATING_LABEL,
} from "../../client/platform/platformTermsChanged";
import { useUpdateRequired } from "../../client/platform/platformUpdateRequired";
import { DOCKED_BUTTON_TEXT } from "../shell/buttonStyles";
import { noteStyle } from "../shell/textStyles";
import { UpdateAction } from "../shell/UpdateAction";

/** Takes the place of a button that this build can no longer get through. */
export function TermsChangedAction({ beside }: { beside?: ReactNode }) {
  return (
    <>
      <TermsChangedMessage />
      {beside === undefined ? (
        <TermsChangedButton />
      ) : (
        <XStack gap="3" items="center" flexWrap="wrap">
          <TermsChangedButton />
          {beside}
        </XStack>
      )}
    </>
  );
}

export function TermsChangedMessage() {
  return (
    // Capped like the button, or at the largest text size it leaves no room above a keyboard.
    <Paragraph role="alert" {...noteStyle} {...DOCKED_BUTTON_TEXT} color="error">
      {TERMS_CHANGED}
    </Paragraph>
  );
}

/** The way to a build that has the new terms. */
export function TermsChangedButton() {
  const update = useUpdateRequired();

  return <UpdateAction {...update} updateLabel={UPDATE_LABEL} updatingLabel={UPDATING_LABEL} />;
}
