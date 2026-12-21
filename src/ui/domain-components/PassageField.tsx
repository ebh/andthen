import type { Ref } from "react";
import { useState } from "react";
import type { TextInputInstance } from "react-native";
import { TextArea, useMedia } from "tamagui";

import { passageFieldLines } from "../../client/logic/passageFieldHeight";
import { isSubmitChord } from "../../client/logic/submitChord";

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
  /** A story's own passages are bare: no box, so the field reads as the end of the story. */
  bare?: boolean;
  placeholder?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  /** Called for ⌘↵ and Ctrl+Enter on the web. */
  onSubmit?: () => void;
}

/** The one passage editor: the opening and every later passage share its typeface and wiring. */
export function PassageField({
  id,
  label,
  value,
  onChange,
  fieldRef,
  describedBy,
  invalid,
  bare = false,
  placeholder,
  onFocus,
  onBlur,
  onSubmit,
}: PassageFieldProps) {
  const media = useMedia();
  const [width, setWidth] = useState(0);
  // The story's type: 20px on a 32px line on a phone, 24px on a 36px line from `md` (`StoryText`).
  const [fontSize, lineHeight] = media.md ? [24, 36] : [20, 32];
  const minHeight = passageFieldLines(value, width, fontSize, bare ? 2 : 3) * lineHeight;

  return (
    <TextArea
      {...(fieldRef === undefined ? {} : { ref: fieldRef })}
      id={id}
      size="xl"
      fontFamily="story"
      aria-label={label}
      aria-describedby={describedBy}
      aria-invalid={invalid}
      value={value}
      onChangeText={onChange}
      {...(placeholder === undefined ? {} : { placeholder })}
      {...(onFocus === undefined ? {} : { onFocus })}
      {...(onBlur === undefined ? {} : { onBlur })}
      onKeyDown={(event: unknown) => {
        if (onSubmit !== undefined && isSubmitChord(event)) {
          onSubmit();
        }
      }}
      minH={minHeight}
      onLayout={(event) => {
        setWidth(event.nativeEvent.layout.width);
      }}
      {...(bare
        ? {
            borderWidth: 0,
            outlineWidth: 0,
            bg: "transparent",
            p: "0",
            fontSize: "xl md:2xl",
            lineHeight: "2xl md:3xl",
          }
        : {})}
    />
  );
}
