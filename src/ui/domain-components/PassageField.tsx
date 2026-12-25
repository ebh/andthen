import type { Ref } from "react";
import { useDeferredValue, useState } from "react";
import type { TextInputInstance } from "react-native";
import { TextArea, isWeb, useMedia } from "tamagui";

import { passageFieldLines, passageType } from "../../client/logic/passageFieldHeight";

interface PassageFieldProps {
  id: string;
  /** The field's accessible name. The caller draws or hides the `Label`. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  fieldRef?: Ref<TextInputInstance>;
  /** The id of the length label. */
  describedBy: string;
  invalid: boolean;
  /** Told to screen readers only. The caller draws it. */
  placeholder?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  onCaretMove?: (selectionEnd: number) => void;
  /** Called for each key on the web, and in a store app for Backspace alone. */
  onKey?: (event: unknown) => void;
  wide?: boolean;
  readOnly?: boolean;
  /** Whether the field has the cursor as its page opens. */
  startsFocused?: boolean;
  minHeight?: number;
}

// `TextArea` fixes its own height from `rows`, so these grow the field only with `h="auto"`.
const GROWS_WITH_TEXT_PROPS = isWeb
  ? { style: { fieldSizing: "content" } as const }
  : { numberOfLines: 0, scrollEnabled: false };

// React Native's field keeps a touch that turns into a scroll, takes its end for a tap, and opens the
// keyboard. The page scrolls under a finger on this field, so the page may take the touch.
const DRAG_SCROLLS_PAGE_PROPS = isWeb ? {} : { rejectResponderTermination: false };

// Both platforms draw a placeholder in the field's own font, which would make it look like the story.
// The store apps' field has no other way to tell a screen reader about it, so there it is drawn unseen.
function unseenPlaceholder(placeholder: string) {
  return isWeb
    ? { "aria-placeholder": placeholder }
    : ({ placeholder, placeholderTextColor: "rgba(0, 0, 0, 0)" } as const);
}

const MIN_LINES = 2;

/** Too small to show, as layout rounds to whole pixels. */
const REMEASURE_HEIGHT = 0.01;

/**
 * The one passage editor: the opening and every later passage share its typeface and wiring. It has no
 * box, so what is written in it reads as part of the story.
 */
export function PassageField({
  id,
  label,
  value,
  onChange,
  fieldRef,
  describedBy,
  invalid,
  placeholder,
  onFocus,
  onBlur,
  onCaretMove,
  onKey,
  wide,
  readOnly = false,
  startsFocused = false,
  minHeight = 0,
}: PassageFieldProps) {
  const media = useMedia();
  const large = wide ?? media.md;
  const [width, setWidth] = useState(0);
  // React Native measures the field before it takes a text set by code, so a suggestion longer than the
  // draft it replaces would be cut off. A second render with another height measures it again.
  const isMeasured = useDeferredValue(value) === value || isWeb;
  const { fontSize, lineHeight } = passageType(large);
  const lines = growsWithText() ? MIN_LINES : passageFieldLines(value, width, fontSize, MIN_LINES);

  return (
    <TextArea
      {...(fieldRef === undefined ? {} : { ref: fieldRef })}
      id={id}
      size="xl"
      // A store app's field already takes its direction from its text.
      {...(isWeb && { dir: "auto" })}
      fontFamily="story"
      aria-label={label}
      aria-describedby={describedBy}
      aria-invalid={invalid}
      value={value}
      readOnly={readOnly}
      {...(startsFocused && (isWeb ? { autoFocus: true } : { autoFocusNative: true }))}
      onChangeText={onChange}
      {...(placeholder === undefined ? {} : unseenPlaceholder(placeholder))}
      {...(onFocus === undefined ? {} : { onFocus })}
      {...(onBlur === undefined ? {} : { onBlur })}
      onSelectionChange={(event) => {
        onCaretMove?.(event.nativeEvent.selection.end);
      }}
      onKeyDown={(event: unknown) => {
        onKey?.(event);
      }}
      {...(!isWeb &&
        onKey !== undefined && {
          onKeyPress: ({ nativeEvent }) => {
            if (nativeEvent.key === "Backspace") {
              onKey(nativeEvent);
            }
          },
        })}
      // iOS can measure the field from text a few letters old while a person types fast.
      minH={Math.max(lines * lineHeight, minHeight) + (isMeasured ? 0 : REMEASURE_HEIGHT)}
      h="auto"
      {...GROWS_WITH_TEXT_PROPS}
      {...DRAG_SCROLLS_PAGE_PROPS}
      onLayout={(event) => {
        setWidth(event.nativeEvent.layout.width);
      }}
      borderWidth={0}
      outlineWidth={0}
      bg="transparent"
      p="0"
      color="draft"
      caretColor="primary"
      fontSize={fontSize}
      lineHeight={large ? "36px" : "32px"}
    />
  );
}

// Firefox and older browsers have no `field-sizing`.
function growsWithText(): boolean {
  return !isWeb || ("CSS" in window && CSS.supports("field-sizing", "content"));
}
