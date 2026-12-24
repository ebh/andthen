import { Progress } from "tamagui";

import { passageLengthView } from "../../client/logic/passageLength";

interface LengthBarProps {
  length: number;
  /** On a phone it runs to the edges of the bar it tops. */
  phone: boolean;
  gapBelow: number;
}

/** A line that fills as a passage grows, and is thicker and red past the limit. The count beside it says so too. */
export function LengthBar({ length, phone, gapBelow }: LengthBarProps) {
  const { percent, over } = passageLengthView(length);

  return (
    <Progress
      aria-hidden
      value={percent}
      w="auto"
      minW={0}
      h={over ? 5 : 3}
      mb={gapBelow}
      mx={phone ? -12 : 0}
      rounded={phone ? 0 : 2}
      bg="soft"
    >
      <Progress.Indicator bg={over ? "error" : "primary"} />
    </Progress>
  );
}
