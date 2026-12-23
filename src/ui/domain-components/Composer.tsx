import type { Ref } from "react";
import { useId, useRef } from "react";
import type { TextInputInstance } from "react-native";
import { Label, Paragraph, type TamaguiElement, VisuallyHidden, YStack } from "tamagui";

import { MAX_PASSAGE_LENGTH, passageLength } from "../../shared/validation";
import type { Store } from "../../client/services/store";
import { PassageField } from "./PassageField";
import { useKeepAboveKeyboard } from "../shell/useKeepAboveKeyboard";

interface ComposerProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  /** Lets the parent move focus into the field, e.g. after filling it. */
  fieldRef: Ref<TextInputInstance>;
  /** The id of the length label in `AddBar`, which the field names with `aria-describedby`. */
  lengthLabelId: string;
  /** The height of the room under the story for `AddBar`, which floats over the keyboard's top edge. */
  addBarRoom: Store<number>;
  /** Why the last send failed, or null. It sits under the field so it scrolls into view with it. */
  error: string | null;
}

/**
 * The end of the story, where the writer's passage goes. It has no box and no visible label, and
 * the text is in the story's typeface, so it reads as the next words of the story. The
 * length line and the buttons are `AddBar`, which floats above the keyboard.
 */
export function Composer({
  label,
  value,
  onChange,
  onSubmit,
  fieldRef,
  lengthLabelId,
  addBarRoom,
  error,
}: ComposerProps) {
  const fieldId = useId();
  const field = useRef<TamaguiElement>(null);
  const { onTargetLayout, ...keyboardClearance } = useKeepAboveKeyboard(field, addBarRoom);

  return (
    <YStack
      ref={field}
      gap="2"
      w="100%"
      onLayout={(event) => {
        onTargetLayout(event, value);
      }}
    >
      <VisuallyHidden aria-hidden>
        <Label htmlFor={fieldId}>{label}</Label>
      </VisuallyHidden>
      <PassageField
        id={fieldId}
        label={label}
        value={value}
        onChange={onChange}
        fieldRef={fieldRef}
        describedBy={lengthLabelId}
        invalid={passageLength(value) > MAX_PASSAGE_LENGTH}
        bare
        placeholder="And then…"
        {...keyboardClearance}
        onSubmit={onSubmit}
      />
      <Paragraph role="alert" minH="6" color="error">
        {error}
      </Paragraph>
    </YStack>
  );
}
