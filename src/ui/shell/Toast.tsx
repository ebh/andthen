import { Button, Input, Paragraph, XStack, YStack } from "tamagui";

import type { ToastMessage } from "../../client/hooks/useToast";
import { selectAll } from "../../client/platform/platformFocus";
import { buttonTextStyle, signButton, textButton } from "./buttonStyles";
import { fixedTextSize } from "./textStyles";

interface ToastProps {
  message: ToastMessage | null;
  /** Hears "Undo" before the message's own `undo` runs. */
  onUndo: () => void;
  /** Hears the message with a link being closed. */
  onClose: () => void;
}

export function Toast({ message, onUndo, onClose }: ToastProps) {
  if (message === null) {
    return null;
  }
  const { text, undo, link } = message;

  return (
    <XStack
      position="absolute"
      b={110}
      l={20}
      r={20}
      z={30}
      justify="center"
      pointerEvents="box-none"
    >
      <XStack
        bg="color"
        rounded={20}
        px={18}
        py={undo === undefined && link === undefined ? 10 : 4}
        gap={12}
        items="center"
        shrink={1}
      >
        <YStack shrink={1} py={link === undefined ? 0 : 6}>
          <Paragraph color="on-color" fontSize={15} lineHeight="20px">
            {text}
          </Paragraph>
          {link !== undefined && (
            <Input
              aria-label="Invite link"
              value={link}
              readOnly
              onPress={(event) => {
                selectAll(event.target);
              }}
              fontFamily="body"
              color="on-color"
              // iOS Safari zooms the page in on a field with smaller text.
              fontSize={16}
              lineHeight="20px"
              fontWeight="600"
              p={0}
              borderWidth={0}
              bg="transparent"
            />
          )}
        </YStack>
        {link !== undefined && (
          <Button {...signButton} mr={-8} aria-label="Close message" onPress={onClose}>
            <Paragraph
              aria-hidden
              color="on-color"
              fontSize={18}
              lineHeight="22px"
              {...fixedTextSize}
            >
              ✕
            </Paragraph>
          </Button>
        )}
        {undo !== undefined && (
          <Button
            {...textButton}
            minH={36}
            onPress={() => {
              onUndo();
              undo();
            }}
          >
            <Button.Text
              {...buttonTextStyle}
              fontSize={15}
              color="on-color"
              textDecorationLine="underline"
            >
              Undo
            </Button.Text>
          </Button>
        )}
      </XStack>
    </XStack>
  );
}
