import type { KeyboardEvent } from "react";
import { Text, isWeb } from "tamagui";

import { isRevealKey } from "../../../client/logic/blocks";
import { standIn } from "../../../client/logic/standIn";

interface ObscuredPassageProps {
  text: string;
  label: string;
  onReveal?: () => void;
}

/**
 * Must stay a `Text`: a button is one box and cannot wrap inline with the words around it. iOS draws
 * no `filter` on nested text, and VoiceOver reads the nested words and ignores an `aria-label` there.
 */
export function ObscuredPassage({ text, label, onReveal }: ObscuredPassageProps) {
  if (!isWeb) {
    return (
      <Text
        color="muted"
        {...(onReveal !== undefined && {
          role: "button" as const,
          onPress: onReveal,
          textDecorationLine: "underline",
        })}
      >
        {label}
      </Text>
    );
  }

  const behaviour =
    onReveal === undefined
      ? { role: "img" as const }
      : {
          role: "button" as const,
          tabIndex: 0,
          cursor: "pointer",
          onPress: onReveal,
          onKeyDown: (event: KeyboardEvent) => {
            if (isRevealKey(event.key)) {
              event.preventDefault();
              onReveal();
            }
          },
        };

  return (
    <Text aria-label={label} {...behaviour}>
      {/* The blur sits on the filler, so a focus ring on the outer span stays sharp. */}
      <Text aria-hidden filter="blur(4px)">
        {standIn(text)}
      </Text>
    </Text>
  );
}
