import { useId, useState, type Ref } from "react";
import type { TextInputInstance } from "react-native";
import { Label, Paragraph, VisuallyHidden, YStack } from "tamagui";

import { useStore } from "../../client/hooks/useStore";
import { caretInNewText } from "../../client/logic/caretInNewText";
import { textToCaretWordEnd } from "../../client/logic/caretWord";
import { passageType, placeholderFontSize } from "../../client/logic/passageFieldHeight";
import { focusedCaret } from "../../client/platform/platformCaret";
import { MAX_PASSAGE_LENGTH, passageLength } from "../../shared/validation";
import { PassageField } from "./PassageField";

interface WritingFieldProps {
  /** Names the field. The label is there but not shown. */
  label: string;
  placeholder: string;
  value: string;
  /** Says whether the page took the text. False when it took the change for something else. */
  onChange: (text: string) => boolean;
  wide: boolean;
  readOnly?: boolean;
  /** Whether the field has the cursor as its page opens. */
  startsFocused?: boolean;
  fieldRef: Ref<TextInputInstance>;
  placeRef: (node: unknown) => void;
  /** The text laid out again up to the caret, which ends at the caret's line. */
  caretRef: (node: unknown) => void;
  lengthLabelId: string;
  /** The id of what says why the text was refused. */
  refusalId?: string;
  onFocus: () => void;
  onBlur: () => void;
  onCaretLine: (bottom: number) => void;
  /** Says whether the page took the key, which then does nothing in the field. */
  onKey: (event: unknown, caret: number) => boolean;
}

/** The bare field a passage is written in, on the page itself, with the line its caret is on. */
export function WritingField({
  label,
  placeholder,
  value,
  onChange,
  wide,
  readOnly = false,
  startsFocused = false,
  fieldRef,
  placeRef,
  caretRef,
  lengthLabelId,
  refusalId,
  onFocus,
  onBlur,
  onCaretLine,
  onKey,
}: WritingFieldProps) {
  const fieldId = useId();
  const [reported, setReported] = useState({ draft: value, caret: value.length });
  const [caretLineBottom, setCaretLineBottom] = useState(0);
  if (reported.draft !== value) {
    setReported({ draft: value, caret: caretInNewText(reported, value) });
  }
  const caret = useStore(focusedCaret) ?? reported.caret;
  const { fontSize, lineHeight } = passageType(wide);

  return (
    <>
      <VisuallyHidden aria-hidden>
        <Label htmlFor={fieldId}>{label}</Label>
      </VisuallyHidden>
      <YStack ref={placeRef} position="relative">
        <PassageField
          id={fieldId}
          label={label}
          value={value}
          onChange={(text) => {
            if (onChange(text)) {
              setReported((last) => ({ ...last, draft: text }));
            }
          }}
          fieldRef={fieldRef}
          describedBy={refusalId === undefined ? lengthLabelId : `${refusalId} ${lengthLabelId}`}
          invalid={refusalId !== undefined || passageLength(value) > MAX_PASSAGE_LENGTH}
          wide={wide}
          readOnly={readOnly}
          startsFocused={startsFocused}
          placeholder={placeholder}
          onFocus={onFocus}
          onBlur={onBlur}
          onCaretMove={(position) => {
            setReported((last) => ({ ...last, caret: position }));
          }}
          minHeight={caretLineBottom}
          onKey={(event) => {
            if (onKey(event, caret) && isCancellable(event)) {
              event.preventDefault();
            }
          }}
        />
        {value === "" && (
          <Paragraph
            aria-hidden
            position="absolute"
            t={0}
            l={0}
            r={0}
            pointerEvents="none"
            // Copying the story must not take these words with it.
            select="none"
            fontFamily="body"
            fontSize={placeholderFontSize(wide)}
            lineHeight={`${lineHeight.toString()}px`}
            color="placeholder-color"
          >
            {placeholder}
          </Paragraph>
        )}
        {/* No platform says where a caret is drawn, so the text up to it is laid out again to find its line. */}
        <YStack
          ref={caretRef}
          aria-hidden
          position="absolute"
          t={0}
          l={0}
          r={0}
          opacity={0}
          pointerEvents="none"
          onLayout={(event) => {
            const { height } = event.nativeEvent.layout;
            setCaretLineBottom(height);
            onCaretLine(height);
          }}
        >
          <Paragraph
            fontFamily="story"
            fontSize={fontSize}
            lineHeight={`${lineHeight.toString()}px`}
            whiteSpace="pre-wrap"
          >
            {`${textToCaretWordEnd(value, caret)}\u200B`}
          </Paragraph>
        </YStack>
      </YStack>
    </>
  );
}

function isCancellable(event: unknown): event is { preventDefault: () => void } {
  return (
    event instanceof Object &&
    "preventDefault" in event &&
    typeof event.preventDefault === "function"
  );
}
