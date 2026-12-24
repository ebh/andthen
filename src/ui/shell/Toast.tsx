import { Button, Input, Paragraph, XStack, YStack } from "tamagui";

import type { ToastMessage } from "../../client/hooks/useToast";
import { selectAll } from "../../client/platform/platformFocus";
import { buttonTextStyle, signButton, textButton } from "./buttonStyles";
import { fixedTextSize } from "./textStyles";
import { useScreenInsets } from "./useScreenInsets";

interface ToastProps {
  message: ToastMessage | null;
  /** Something else is between the message and the bottom of the screen. */
  aboveOther?: boolean;
  /** Hears "Undo" before the message's own `undo` runs. */
  onUndo: () => void;
  /** Hears the message with a link being closed. */
  onClose: () => void;
}

const ROOM_ROUND_IT = 12;
const LEAST_FOOT = 16;

/** Takes its own height where it is put: the page holds it at the bottom, and a sheet under its content. */
export function Toast({ message, aboveOther = false, onUndo, onClose }: ToastProps) {
  const { bottom } = useScreenInsets();
  if (message === null) {
    return null;
  }
  const { text, undo, link } = message;

  return (
    <XStack
      px={20}
      pt={ROOM_ROUND_IT}
      pb={aboveOther ? ROOM_ROUND_IT : Math.max(LEAST_FOOT, bottom)}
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
