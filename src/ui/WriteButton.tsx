import { useEffect, useState } from "react";
import { Animated, useWindowDimensions } from "react-native";
import { Button, YStack } from "tamagui";

const SLIDE_MS = 200;

interface WriteButtonProps {
  visible: boolean;
  onPress: () => void;
}

/** The main action, pinned to the bottom of the screen. It slides up while the composer is off screen. */
export function WriteButton({ visible, onPress }: WriteButtonProps) {
  const [offset] = useState(() => new Animated.Value(1));
  const { height: screenHeight } = useWindowDimensions();

  useEffect(() => {
    Animated.timing(offset, {
      toValue: visible ? 0 : 1,
      duration: SLIDE_MS,
      useNativeDriver: false,
    }).start();
  }, [visible, offset]);

  return (
    <Animated.View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        transform: [
          {
            translateY: offset.interpolate({ inputRange: [0, 1], outputRange: [0, screenHeight] }),
          },
        ],
      }}
    >
      <YStack p="5" items="center" pointerEvents="box-none" aria-hidden={!visible}>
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
    </Animated.View>
  );
}
