import { useContext, useId, useRef, useState, type ReactNode } from "react";
import { Form, Input, Label, Paragraph, YStack, isWeb } from "tamagui";

import type { NameEntry } from "../../client/hooks/useNameEntry";
import { nameHint } from "../../client/logic/userName";
import { onNewHeight } from "../../client/services/onNewHeight";
import { primaryButton } from "../shell/buttonStyles";
import { PageFieldsContext } from "../shell/PageFieldsContext";
import { bodyTextStyle, noteStyle } from "../shell/textStyles";
import { TextWithLinks } from "../shell/TextWithLinks";

interface NameInputProps {
  entry: Pick<NameEntry, "attachField" | "typed" | "type" | "problem" | "focusChanged">;
  /** What Return in the field does, and whether that is under way, when the name must not change. */
  onSubmit: () => void;
  submitting: boolean;
  /** Whether the hint says the name can be changed in Settings. */
  offersSettings?: boolean;
  /** Under the field and what is said about it. */
  below?: ReactNode;
}

/** A field for a display name, with what the name is for or what is wrong with it. */
export function NameInput({
  entry,
  onSubmit,
  submitting,
  offersSettings = true,
  below,
}: NameInputProps) {
  const nameId = useId();
  const hintId = useId();
  const page = useContext(PageFieldsContext);
  const block = useRef<unknown>(null);
  const [resized] = useState(() => onNewHeight(page.changed));
  const { attachField, typed, type, problem, focusChanged } = entry;
  const hint = nameHint(typed, offersSettings);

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
        onLayout={resized}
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
            <TextWithLinks>{problem.message}</TextWithLinks>
          </Paragraph>
        )}
        {below}
      </YStack>
    </Form>
  );
}
