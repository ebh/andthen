import { Checkbox, Host } from "@expo/ui";
import type { ReactNode, Ref } from "react";
import { useId, useRef } from "react";
import type { TextInputInstance } from "react-native";
import { Button, Form, Label, Paragraph, TextArea, XStack, YStack, useTheme } from "tamagui";

import { MAX_PASSAGE_LENGTH, passageLength, validatePassage } from "../shared/validation";
import { useKeepAboveKeyboard } from "./useKeepAboveKeyboard";

interface ComposerProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  submitting: boolean;
  submitLabel: string;
  /** Lets the parent move focus into the field, e.g. after filling it. */
  fieldRef: Ref<TextInputInstance>;
  newParagraph: { checked: boolean; onChange: (checked: boolean) => void };
  /** A secondary action, placed beside the submit button. */
  extraAction: ReactNode;
  /** Why the last send failed, or null. It sits inside the form so it scrolls into view with the field. */
  error: string | null;
}

/** A passage editor with a live grapheme counter. The parent owns the text so it survives a failed submit. */
export function Composer({
  label,
  value,
  onChange,
  onSubmit,
  submitting,
  submitLabel,
  fieldRef,
  newParagraph,
  extraAction,
  error,
}: ComposerProps) {
  const fieldId = useId();
  const counterId = useId();
  const theme = useTheme();
  const length = passageLength(value);
  const tooLong = length > MAX_PASSAGE_LENGTH;
  const canSubmit = validatePassage(value).ok && !submitting;
  const form = useRef<unknown>(null);
  const { onFocus, onBlur } = useKeepAboveKeyboard(form);

  return (
    <Form
      ref={form}
      onSubmit={() => {
        if (canSubmit) {
          onSubmit();
        }
      }}
      gap="2"
      w="100%"
    >
      <Label htmlFor={fieldId}>{label}</Label>
      <TextArea
        ref={fieldRef}
        id={fieldId}
        size="xl"
        aria-label={label}
        fontFamily="story"
        value={value}
        onChangeText={onChange}
        onFocus={onFocus}
        onBlur={onBlur}
        aria-describedby={counterId}
        aria-invalid={tooLong}
      />
      {/* On iOS this is a SwiftUI Toggle: only its switch responds to a press, not the label text. */}
      <Host matchContents seedColor={theme.primary.val}>
        <Checkbox
          label="New paragraph"
          value={newParagraph.checked}
          onValueChange={newParagraph.onChange}
        />
      </Host>
      <XStack flexWrap="wrap" items="center" justify="space-between" gap="2">
        <Paragraph id={counterId} color={tooLong ? "error" : "muted"}>
          {length} / {MAX_PASSAGE_LENGTH}
          {tooLong ? " (too long)" : ""}
        </Paragraph>
        <YStack gap="2" w="100% md:auto" flexDirection="column md:row">
          {extraAction}
          <Form.Trigger asChild>
            <Button size="xl" theme="brand" disabled={!canSubmit}>
              {submitting ? "Sending…" : submitLabel}
            </Button>
          </Form.Trigger>
        </YStack>
      </XStack>
      <Paragraph role="alert" minH="6" color="error">
        {error}
      </Paragraph>
    </Form>
  );
}
