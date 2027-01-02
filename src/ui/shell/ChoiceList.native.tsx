import { Button, Divider, HStack, Host, Image, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityAddTraits,
  accessibilityHidden,
  accessibilityHint,
  accessibilityLabel,
  buttonStyle,
  contentShape,
  font,
  foregroundStyle,
  frame,
  hidden,
  multilineTextAlignment,
  padding,
  shapes,
} from "@expo/ui/swift-ui/modifiers";
import { Fragment } from "react";
import { Paragraph, YStack, useTheme } from "tamagui";

import type { ChoiceListProps } from "./ChoiceList";
import { bodyTextStyle } from "./textStyles";

const ROW_HEIGHT = 48;

/**
 * A row for each choice, with the system's tick on the chosen one. SwiftUI draws its own list of
 * choices only inside a `List`, which scrolls by itself and can't sit in a page.
 */
export function ChoiceList<Value extends string>({
  label,
  choices,
  chosen,
  onChoose,
}: ChoiceListProps<Value>) {
  const theme = useTheme();

  return (
    <YStack gap="1">
      <Paragraph {...bodyTextStyle} fontWeight="600">
        {label}
      </Paragraph>
      <Host matchContents={{ vertical: true }} ignoreSafeArea="all">
        <VStack alignment="leading" spacing={0}>
          {choices.map((choice, index) => (
            <Fragment key={choice.value}>
              {index > 0 && <Divider />}
              <Button
                onPress={() => {
                  onChoose(choice.value);
                }}
                modifiers={[
                  buttonStyle("plain"),
                  accessibilityLabel(choice.label),
                  ...(choice.note === undefined ? [] : [accessibilityHint(choice.note)]),
                  ...(choice.value === chosen ? [accessibilityAddTraits(["isSelected"])] : []),
                ]}
              >
                <HStack
                  spacing={12}
                  modifiers={[
                    // Two lines of large text fill the least height, and would touch the divider.
                    padding({ vertical: 10 }),
                    frame({ minHeight: ROW_HEIGHT }),
                    contentShape(shapes.rectangle()),
                  ]}
                >
                  <VStack alignment="leading" spacing={2}>
                    <Text
                      modifiers={[
                        font({ textStyle: "body" }),
                        foregroundStyle(theme.color.val),
                        multilineTextAlignment("leading"),
                      ]}
                    >
                      {choice.label}
                    </Text>
                    {choice.note !== undefined && (
                      <Text
                        modifiers={[
                          font({ textStyle: "footnote" }),
                          foregroundStyle(theme.muted.val),
                          multilineTextAlignment("leading"),
                        ]}
                      >
                        {choice.note}
                      </Text>
                    )}
                  </VStack>
                  <Spacer />
                  <Image
                    systemName="checkmark"
                    color={theme.primary.val}
                    modifiers={[hidden(choice.value !== chosen), accessibilityHidden(true)]}
                  />
                </HStack>
              </Button>
            </Fragment>
          ))}
        </VStack>
      </Host>
    </YStack>
  );
}
