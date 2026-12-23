import { YStack } from "tamagui";

const TURN = { left: "45deg", right: "225deg", down: "-45deg" } as const;

export function Chevron({
  to,
  size = 8,
  color = "muted",
}: {
  to: keyof typeof TURN;
  size?: number;
  color?: "muted" | "on-color" | "primary";
}) {
  return (
    <YStack
      aria-hidden
      w={size}
      h={size}
      shrink={0}
      borderColor={color}
      borderLeftWidth={2}
      borderBottomWidth={2}
      rotate={TURN[to]}
    />
  );
}
