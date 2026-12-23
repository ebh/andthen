import { Progress } from "tamagui";

export function TimeLeftBar({ percent, height }: { percent: number; height: number }) {
  return (
    <Progress aria-hidden value={percent} w="100%" minW={0} h={height} bg="soft">
      <Progress.Indicator bg="primary" />
    </Progress>
  );
}
