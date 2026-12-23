import { Select } from "tamagui";

export interface ChoicePickerProps {
  label: string;
  choices: readonly { value: string; label: string }[];
  chosen: string;
  onChoose: (value: string) => void;
}

/** One choice from a list too long to show as buttons, as each platform offers it. */
export function ChoicePicker({ label, choices, chosen, onChoose }: ChoicePickerProps) {
  return (
    <Select native size="xl" value={chosen} onValueChange={onChoose}>
      <Select.Content>
        <Select.Viewport>
          <Select.Group
            aria-label={label}
            w="100%"
            minH={44}
            px={12}
            rounded={10}
            bg="background"
            color="color"
            fontSize={16}
            borderWidth={1}
            borderColor="border-color"
          >
            {choices.map((choice) => (
              <Select.Item key={choice.value} value={choice.value}>
                <Select.ItemText>{choice.label}</Select.ItemText>
              </Select.Item>
            ))}
          </Select.Group>
        </Select.Viewport>
      </Select.Content>
    </Select>
  );
}
