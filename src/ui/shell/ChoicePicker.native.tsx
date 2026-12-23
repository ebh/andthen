import { Host, Menu, RNHostView, Toggle } from "@expo/ui/swift-ui";
import { accessibilityLabel, menuOrder } from "@expo/ui/swift-ui/modifiers";
import { useState } from "react";
import { Paragraph, XStack, YStack } from "tamagui";

import { Chevron } from "./Chevron";
import type { ChoicePickerProps } from "./ChoicePicker";

export function ChoicePicker({ label, choices, chosen, onChoose }: ChoicePickerProps) {
  const [width, setWidth] = useState(0);
  const chosenLabel = choices.find(({ value }) => value === chosen)?.label ?? "";

  return (
    // The menu hugs its button, so the button is told the width to fill.
    <YStack
      onLayout={(event) => {
        setWidth(event.nativeEvent.layout.width);
      }}
    >
      <Host ignoreSafeArea="all">
        <Menu
          // iOS otherwise turns a menu that opens upwards around, with the first choice out of view.
          modifiers={[menuOrder("fixed"), accessibilityLabel(`${label}, ${chosenLabel}`)]}
          label={
            <RNHostView matchContents>
              <XStack
                w={width}
                minH={44}
                px={12}
                py={8}
                gap={8}
                items="center"
                rounded={10}
                borderWidth={1}
                borderColor="border-color"
                bg="group"
              >
                <Paragraph flex={1} fontSize={16} lineHeight="22px">
                  {chosenLabel}
                </Paragraph>
                <Chevron to="down" />
              </XStack>
            </RNHostView>
          }
        >
          {choices.map((choice) => (
            <Toggle
              key={choice.value}
              label={choice.label}
              isOn={choice.value === chosen}
              onIsOnChange={() => {
                onChoose(choice.value);
              }}
            />
          ))}
        </Menu>
      </Host>
    </YStack>
  );
}
