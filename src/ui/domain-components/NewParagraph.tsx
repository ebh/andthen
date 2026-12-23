import { Checkbox, Paragraph, Text, YStack } from "tamagui";

import { keepsFieldFocus } from "../shell/buttonStyles";
import { fixedTextSize, smallNoteStyle } from "../shell/textStyles";

interface NewParagraphProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  look: "words" | "sign" | "captioned-sign";
  /** For a row whose other controls stop growing there, so they all still fit. */
  largestTextScale?: number;
}

const LABEL = "New paragraph";

export function NewParagraph({ checked, onChange, look, largestTextScale }: NewParagraphProps) {
  return (
    <Checkbox
      checked={checked}
      onCheckedChange={(next) => {
        onChange(next === true);
      }}
      aria-label={LABEL}
      flexDirection="row"
      items="center"
      justify="center"
      w="auto"
      h="auto"
      minH={44}
      minW={44}
      gap={8}
      px={look === "words" ? 0 : look === "sign" ? 0 : 8}
      shrink={0}
      cursor="pointer"
      borderWidth={0}
      rounded={10}
      bg={look !== "words" && checked ? "primary" : "transparent"}
      {...keepsFieldFocus}
    >
      {look === "words" ? (
        <>
          <YStack
            w={20}
            h={20}
            rounded={6}
            borderWidth={1.5}
            borderColor={checked ? "primary" : "border-color"}
            bg={checked ? "primary" : "transparent"}
            items="center"
            justify="center"
          >
            {checked && (
              <Text
                color="on-primary"
                fontSize={13}
                lineHeight="16px"
                fontWeight="700"
                {...fixedTextSize}
              >
                ✓
              </Text>
            )}
          </YStack>
          <Paragraph
            color="muted"
            fontSize={15}
            lineHeight="20px"
            {...(largestTextScale !== undefined && { maxFontSizeMultiplier: largestTextScale })}
          >
            {LABEL}
          </Paragraph>
        </>
      ) : (
        <>
          {look === "captioned-sign" && (
            <Paragraph
              {...smallNoteStyle}
              fontSize={13}
              lineHeight="15px"
              text="right"
              whiteSpace="pre-wrap"
              maxFontSizeMultiplier={1.2}
              color={checked ? "on-primary" : "muted"}
            >
              {"New\nparagraph"}
            </Paragraph>
          )}
          <Text
            fontFamily="story"
            fontSize={21}
            lineHeight="26px"
            fontWeight="600"
            {...fixedTextSize}
            color={checked ? "on-primary" : "muted"}
          >
            ¶
          </Text>
        </>
      )}
    </Checkbox>
  );
}
