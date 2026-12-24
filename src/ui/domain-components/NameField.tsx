import { useContext, useId, useRef } from "react";
import { Button, Form, Input, Label, Paragraph, YStack, isWeb } from "tamagui";

import { useHasWaited } from "../../client/hooks/useHasWaited";
import type { NameEntry } from "../../client/hooks/useNameEntry";
import { nameHint } from "../../client/logic/userName";
import { primaryButton, secondaryButton } from "../shell/buttonStyles";
import { PageFieldsContext } from "../shell/PageFieldsContext";
import { RouteLink } from "../shell/RouteLink";
import { bodyTextStyle, linkStyle, noteStyle } from "../shell/textStyles";

interface NameFieldProps {
  entry: NameEntry;
  /** What Return in the field does, and whether that is under way, when the name must not change. */
  onSubmit: () => void;
  submitting: boolean;
  /** Where a name that may be the user's own sends them, and what to do before it does. */
  signInHref: string;
  onSignIn?: () => void;
  /** Whether the reader has already waited long enough to be told, for a form that came up late. */
  hasWaited?: boolean;
}

/**
 * The name field, shown only while the user has no name. It waits for the answer rather than
 * showing the field and taking it away, and a user who has a name sees nothing here.
 */
export function NameField({
  entry,
  onSubmit,
  submitting,
  signInHref,
  onSignIn,
  hasWaited = false,
}: NameFieldProps) {
  const nameId = useId();
  const hintId = useId();
  const page = useContext(PageFieldsContext);
  const block = useRef<unknown>(null);

  if (entry.step === "loading") {
    return <LoadingName hasWaited={hasWaited} />;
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

  const { attachField, typed, type, problem, focusChanged } = entry;
  const hint = nameHint(typed);

  return (
    // A browser submits a form on Enter, but not on the Enter that ends a word in an input method,
    // which Tamagui's `onSubmitEditing` can't tell apart.
    <Form
      w="100%"
      onSubmit={() => {
        onSubmit();
      }}
    >
      <YStack
        ref={(node: unknown) => {
          block.current = node;
        }}
        gap="2"
        w="100%"
        maxW="narrow"
        // A longer line under the field may have gone behind the keyboard.
        onLayout={page.changed}
      >
        <Label {...bodyTextStyle} htmlFor={nameId} fontWeight="600">
          Your name
        </Label>
        <Input
          ref={attachField}
          id={nameId}
          size="xl"
          px="3"
          minH={primaryButton.minH}
          borderColor={problem !== null || hint.isOver ? "error" : "border-color"}
          aria-label="Your name"
          aria-describedby={hintId}
          aria-invalid={problem !== null || hint.isOver}
          autoComplete="nickname"
          value={typed}
          // On iOS a field that turns read-only closes the keyboard and can't take the cursor back in
          // time to show a refusal, so there it stays open and drops what is typed.
          readOnly={isWeb && submitting}
          onChangeText={(text) => {
            if (!submitting) {
              type(text);
            }
          }}
          {...(!isWeb && { onSubmitEditing: onSubmit })}
          submitBehavior="submit"
          onFocus={() => {
            focusChanged(true);
            page.focused(() => ({ field: block.current }));
          }}
          onBlur={() => {
            focusChanged(false);
            page.blurred();
          }}
        />
        {problem === null ? (
          <Paragraph key="hint" id={hintId} {...noteStyle} color={hint.isOver ? "error" : "muted"}>
            {hint.text}
          </Paragraph>
        ) : (
          <Paragraph key="problem" id={hintId} role="alert" {...noteStyle} color="error">
            {problem.message}
          </Paragraph>
        )}
        {problem?.offersSignIn === true && (
          <YStack items="flex-start">
            <RouteLink href={signInHref} {...(onSignIn && { onPress: onSignIn })} {...linkStyle}>
              Sign in
            </RouteLink>
          </YStack>
        )}
      </YStack>
    </Form>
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
