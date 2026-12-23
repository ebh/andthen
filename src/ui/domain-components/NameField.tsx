import { useId } from "react";
import { Button, Input, Label, Paragraph, YStack, isWeb } from "tamagui";

import { useHasWaited } from "../../client/hooks/useHasWaited";
import { nameStep, type UserNameLoad } from "../../client/logic/userName";

interface NameFieldProps {
  load: UserNameLoad;
  reload: () => void;
  value: string;
  onChange: (value: string) => void;
  /** Whether the reader has already waited long enough to be told, for a form that came up late. */
  hasWaited?: boolean;
  /** Lets the form that holds the field scroll itself clear of the on-screen keyboard. */
  onFocus?: () => void;
  onBlur?: () => void;
}

/**
 * The name field, shown only while the user has no name. It waits for the answer rather than
 * showing the field and taking it away, and a user who has a name sees nothing here.
 */
export function NameField({
  load,
  reload,
  value,
  onChange,
  hasWaited = false,
  onFocus,
  onBlur,
}: NameFieldProps) {
  const nameId = useId();
  const step = nameStep(load);

  if (step === "loading") {
    return <LoadingName hasWaited={hasWaited} />;
  }
  if (step === "failed") {
    return (
      <YStack role="alert" gap="3" items="flex-start">
        <Paragraph>Couldn’t check your name.</Paragraph>
        <Button size="xl" variant="outlined" onPress={reload}>
          Try again
        </Button>
      </YStack>
    );
  }
  if (step === "known") {
    return null;
  }

  return (
    <YStack gap="2">
      <Label htmlFor={nameId}>Your name</Label>
      <Input
        id={nameId}
        size="xl"
        aria-label="Your name"
        autoComplete="nickname"
        value={value}
        onChangeText={onChange}
        onFocus={onFocus}
        onBlur={onBlur}
      />
    </YStack>
  );
}

/**
 * In a browser the line takes no room until the wait is long enough to notice. It would push the
 * form down and let it back up a moment later, for everyone who has a name already.
 */
function LoadingName({ hasWaited }: { hasWaited: boolean }) {
  const waitedHere = useHasWaited();
  const waited = hasWaited || waitedHere;
  const unseen = isWeb && !waited;

  return (
    <Paragraph role="status" color="muted" {...(unseen && { position: "absolute", opacity: 0 })}>
      Loading…
    </Paragraph>
  );
}
