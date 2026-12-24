import { useTheme, YStack } from "tamagui";

interface EdgeFadeProps {
  edge: "top" | "bottom";
  height: number;
  solid?: boolean;
  /** How much of the height the fade itself takes. */
  fade?: number;
}

const FADE = 22;

export function EdgeFade({ edge, height, solid = false, fade = FADE }: EdgeFadeProps) {
  const background = useTheme().background.val;
  const direction = edge === "top" ? "to bottom" : "to top";

  return (
    <YStack
      position="absolute"
      l={0}
      r={0}
      {...(edge === "top" ? { t: 0, z: 1 } : { b: 0 })}
      h={height}
      pointerEvents="none"
      {...(solid
        ? { bg: "background" }
        : {
            style: {
              experimental_backgroundImage: `linear-gradient(${direction}, ${background} ${(height - fade).toString()}px, ${background}00)`,
            },
          })}
    />
  );
}
