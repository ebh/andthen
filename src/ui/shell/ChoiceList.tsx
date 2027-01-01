import { useId } from "react";
import { Label, Paragraph, RadioGroup, XStack, YStack } from "tamagui";

import { bodyTextStyle } from "./textStyles";

export interface ChoiceListProps<Value extends string> {
  label: string;
  choices: readonly { value: Value; label: string }[];
  chosen: Value;
  onChoose: (value: Value) => void;
}

// Tamagui moves focus into the group in a way that hides the browser's `focus-visible` ring.
const ringOnAnyFocus = {
  outlineColor: "focus:primary",
  outlineStyle: "focus:solid",
  outlineWidth: "focus:2px",
  outlineOffset: 2,
} as const;

/** One choice from a few that all show. `ChoiceList.native.tsx` draws the platform's own in the store apps. */
export function ChoiceList<Value extends string>({
  label,
  choices,
  chosen,
  onChoose,
}: ChoiceListProps<Value>) {
  const id = useId();

  return (
    <YStack gap="1">
      <Paragraph {...bodyTextStyle} fontWeight="600" aria-hidden>
        {label}
      </Paragraph>
      <RadioGroup
        aria-label={label}
        value={chosen}
        onValueChange={(value) => {
          const choice = choices.find((one) => one.value === value);
          if (choice !== undefined) {
            onChoose(choice.value);
          }
        }}
      >
        {choices.map((choice) => (
          <XStack key={choice.value} items="center" gap="3">
            <RadioGroup.Item
              id={`${id}${choice.value}`}
              value={choice.value}
              size="xl"
              {...ringOnAnyFocus}
            >
              <RadioGroup.Indicator />
            </RadioGroup.Item>
            <Label htmlFor={`${id}${choice.value}`} {...bodyTextStyle} flex={1} minH={44}>
              {choice.label}
            </Label>
          </XStack>
        ))}
      </RadioGroup>
    </YStack>
  );
}
