import { useWindowDimensions } from "react-native";
import { Button, Configuration, YStack } from "tamagui";

import { animations } from "../../client/platform/platformAnimations";

interface WriteButtonProps {
  visible: boolean;
  onPress: () => void;
}

/**
 * The main action, pinned to the bottom of the screen. It slides up while the composer is off
 * screen. Its box clips it, because a button waiting below the screen would make the web page
 * taller, and focusing the field would then scroll the whole page out of place.
 *
 * The animation driver is given here and not in the Tamagui config, where it would also animate
 * the stock controls that carry a transition, such as `Switch` and `Progress`.
 */
export function WriteButton({ visible, onPress }: WriteButtonProps) {
  const { height: screenHeight } = useWindowDimensions();

  return (
    <Configuration animationDriver={animations}>
      <YStack position="absolute" l={0} r={0} b={0} overflow="hidden" pointerEvents="box-none">
        <YStack
          p="5"
          items="center"
          pointerEvents="box-none"
          aria-hidden={!visible}
          transition="quickLessBouncy"
          y={visible ? 0 : screenHeight}
        >
          <YStack w="100%" maxW="story" pointerEvents="box-none">
            <Button
              size="xl"
              theme="brand"
              tabIndex={visible ? 0 : -1}
              pointerEvents={visible ? "auto" : "none"}
              onPress={onPress}
            >
              Write your passage
            </Button>
          </YStack>
        </YStack>
      </YStack>
    </Configuration>
  );
}
