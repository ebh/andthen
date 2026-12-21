import { Paragraph, Progress, YStack } from "tamagui";

import { passageLengthView } from "../../client/logic/passageLength";

interface LengthLineProps {
  length: number;
  /** The id the field's `aria-describedby` names. */
  labelId: string;
}

/**
 * A thin line that fills as a passage grows and turns red past the limit, and a label that says
 * how much is left, or how far over. Colour is not the only sign: the label changes with it.
 */
export function LengthLine({ length, labelId }: LengthLineProps) {
  const { percent, over, label } = passageLengthView(length);

  return (
    <YStack gap="2">
      <Progress aria-hidden value={percent} w="100%" h="1" bg="border-color">
        <Progress.Indicator bg={over ? "error" : "primary"} />
      </Progress>
      <Paragraph id={labelId} color={over ? "error" : "muted"}>
        {label}
      </Paragraph>
    </YStack>
  );
}
