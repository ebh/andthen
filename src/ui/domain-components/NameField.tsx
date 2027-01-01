import { Button, Paragraph, YStack, isWeb } from "tamagui";

import { useHasWaited } from "../../client/hooks/useHasWaited";
import type { NameEntry } from "../../client/hooks/useNameEntry";
import { secondaryButton } from "../shell/buttonStyles";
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
 * The name field, shown only while the user has no name. It waits for the answer rather than
 * showing the field and taking it away, and a user who has a name sees nothing here.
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
  if (entry.step === "known") {
    return null;
  }

  return (
    <NameInput
      entry={entry}
      onSubmit={onSubmit}
      submitting={submitting}
      below={
        entry.problem?.offersSignIn === true && (
          <YStack items="flex-start">
            <RouteLink href={signInHref} {...(onSignIn && { onPress: onSignIn })} {...linkStyle}>
              Sign in
            </RouteLink>
          </YStack>
        )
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
