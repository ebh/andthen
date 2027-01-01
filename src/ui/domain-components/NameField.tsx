import { Button, Paragraph, YStack, isWeb } from "tamagui";

import { useHasWaited } from "../../client/hooks/useHasWaited";
import type { NameEntry } from "../../client/hooks/useNameEntry";
import { USE_NAME_IN } from "../../client/logic/userName";
import { secondaryButton } from "../shell/buttonStyles";
import { ChoiceList } from "../shell/ChoiceList";
import { RouteLink } from "../shell/RouteLink";
import { linkStyle, noteStyle } from "../shell/textStyles";
import { NameInput } from "./NameInput";

interface NameFieldProps {
  entry: NameEntry;
  /** What Return in the field does, and whether that is under way, when the name must not change. */
  onSubmit: () => void;
  submitting: boolean;
  /** Where a name that may be the user's own sends them, and what to do before it does. */
  signInHref: string;
  onSignIn?: () => void;
}

/**
 * The name field, shown while the user has no name or can't use theirs here. It waits for the answer
 * rather than showing the field and taking it away, and a user whose name stands sees nothing.
 */
export function NameField({ entry, onSubmit, submitting, signInHref, onSignIn }: NameFieldProps) {
  if (entry.step === "loading") {
    return <LoadingName />;
  }
  if (entry.step === "failed") {
    return (
      <YStack role="alert" gap="3" items="flex-start">
        <Paragraph {...noteStyle}>Couldn’t check your name.</Paragraph>
        <Button {...secondaryButton} onPress={entry.reload}>
          Try again
        </Button>
      </YStack>
    );
  }
  if (entry.step === "known" && !entry.isChanging) {
    return null;
  }

  return (
    <NameInput
      entry={entry}
      onSubmit={onSubmit}
      submitting={submitting}
      // A new name may be for this story only, which Settings can't change.
      offersSettings={!entry.isChanging}
      below={
        <>
          {entry.problem?.offersSignIn === true && (
            <YStack items="flex-start">
              <RouteLink href={signInHref} {...(onSignIn && { onPress: onSignIn })} {...linkStyle}>
                Sign in
              </RouteLink>
            </YStack>
          )}
          {entry.isChanging && (
            <YStack pt="2">
              <ChoiceList
                label={USE_NAME_IN}
                choices={entry.choices}
                chosen={entry.useDisplayNameIn}
                onChoose={entry.chooseUse}
              />
            </YStack>
          )}
        </>
      }
    />
  );
}

/**
 * In a browser the line takes no room until the wait is long enough to notice. It would push the
 * form down and let it back up a moment later, for everyone who has a name already.
 */
function LoadingName() {
  const waited = useHasWaited();
  const unseen = isWeb && !waited;

  return (
    <Paragraph
      role="status"
      {...noteStyle}
      color="muted"
      {...(unseen && { position: "absolute", opacity: 0 })}
    >
      Loading…
    </Paragraph>
  );
}
