import type { ReactNode } from "react";
import { Button, H2, Paragraph, XStack } from "tamagui";

import { signButton } from "./buttonStyles";
import { fixedTextSize, sectionTitleStyle } from "./textStyles";

// The longest title, "Who wrote what" beside its two buttons, stays on one line of a 375px phone.
// The heading does not scroll, so a taller one would leave less room for what it is the heading of.
// A panel widens with its text, so there a title grows with it.
const LARGEST_TEXT_SCALE_ON_A_PHONE = 1.4;

interface PanelHeadingProps {
  title: string;
  closeLabel: string;
  onClose: () => void;
  start?: ReactNode;
  narrow?: boolean;
  onPhone?: boolean;
}

export function PanelHeading({
  title,
  closeLabel,
  onClose,
  start,
  narrow = false,
  onPhone = false,
}: PanelHeadingProps) {
  return (
    <XStack items="center" gap={8}>
      {start}
      <H2
        {...sectionTitleStyle}
        fontSize={narrow ? 19 : 22}
        lineHeight={narrow ? "25px" : "29px"}
        {...(onPhone && { maxFontSizeMultiplier: LARGEST_TEXT_SCALE_ON_A_PHONE })}
        flex={1}
        outlineStyle="none"
      >
        {title}
      </H2>
      <Button {...signButton} mr={-12} aria-label={closeLabel} onPress={onClose}>
        <Paragraph aria-hidden color="muted" fontSize={18} lineHeight="22px" {...fixedTextSize}>
          ✕
        </Paragraph>
      </Button>
    </XStack>
  );
}
