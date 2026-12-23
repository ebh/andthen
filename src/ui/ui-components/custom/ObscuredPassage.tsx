import type { KeyboardEvent } from "react";
import { Text, isWeb } from "tamagui";

import { isRevealKey } from "../../../client/logic/blocks";

interface ObscuredPassageProps {
  id?: string;
  label: string;
  webAccessibleName: string;
  onReveal?: () => void;
}

/**
 * Must stay a `Text`: a button is one box and cannot wrap inline with the words around it. iOS ignores
 * padding and rounding on nested text, so the tint there is padded with spaces, and VoiceOver reads the
 * nested words and ignores an `aria-label` there.
 */
export function ObscuredPassage({ id, label, webAccessibleName, onReveal }: ObscuredPassageProps) {
  const pressable =
    onReveal === undefined ? {} : { role: "button" as const, cursor: "pointer", onPress: onReveal };
  const look = {
    ...(id !== undefined && { id }),
    color: "muted",
    bg: "soft",
    fontFamily: "body",
    fontSize: 15,
  } as const;

  if (!isWeb) {
    return (
      <Text {...look} {...pressable}>
        {storeAppLabel(label)}
      </Text>
    );
  }

  return (
    <Text
      {...look}
      display="inline-block"
      maxW="100%"
      lineHeight="22px"
      px={9}
      py={1}
      rounded={6}
      select="none"
      aria-label={webAccessibleName}
      {...(onReveal === undefined
        ? { role: "img" as const }
        : {
            ...pressable,
            tabIndex: 0,
            onKeyDown: (event: KeyboardEvent) => {
              if (isRevealKey(event.key)) {
                event.preventDefault();
                onReveal();
              }
            },
          })}
    >
      {label}
    </Text>
  );
}

export function storeAppLabel(label: string): string {
  return `\u00A0${label}\u00A0`;
}
