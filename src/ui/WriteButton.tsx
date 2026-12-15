import { useEffect, useState } from "react";
import { Animated } from "react-native";
import { Button, YStack } from "tamagui";

const HIDDEN_OFFSET = 140;
const SLIDE_MS = 200;

interface WriteButtonProps {
  visible: boolean;
  onPress: () => void;
}

/** The main action, pinned to the bottom of the screen. It slides up while the composer is off screen. */
export function WriteButton({ visible, onPress }: WriteButtonProps) {
  const [offset] = useState(() => new Animated.Value(HIDDEN_OFFSET));

  useEffect(() => {
    Animated.timing(offset, {
      toValue: visible ? 0 : HIDDEN_OFFSET,
      duration: SLIDE_MS,
      useNativeDriver: false,
    }).start();
  }, [visible, offset]);

  return (
    <Animated.View
      pointerEvents={visible ? "box-none" : "none"}
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        transform: [{ translateY: offset }],
      }}
    >
      <YStack p="5" items="center" aria-hidden={!visible}>
        <YStack w="100%" maxW="story">
          <Button size="xl" theme="brand" onPress={onPress}>
            Write your passage
          </Button>
        </YStack>
      </YStack>
    </Animated.View>
  );
}
