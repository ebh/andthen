import { Button, Input, Paragraph, XStack, YStack } from "tamagui";

import type { ToastMessage } from "../../client/hooks/useToast";
import { selectAll } from "../../client/platform/platformFocus";
import { buttonTextStyle, signButton, textButton } from "./buttonStyles";
import { RouteLink } from "./RouteLink";
import { fixedTextSize } from "./textStyles";
import { useScreenInsets } from "./useScreenInsets";

interface ToastProps {
  message: ToastMessage | null;
  /** Something else is between the message and the bottom of the screen. */
  aboveOther?: boolean;
  /** Hears "Undo" before the message's own `undo` runs. */
  onUndo: () => void;
  /** Hears a message that stays being closed. */
  onClose: () => void;
}

const ROOM_ROUND_IT = 12;
const LEAST_FOOT = 16;
/** A message grows up from the foot of the page and does not scroll, so a taller one loses its first words. */
const LARGEST_TEXT = { maxFontSizeMultiplier: 2 } as const;

/** Takes its own height where it is put: the page holds it at the bottom, and a sheet under its content. */
export function Toast({ message, aboveOther = false, onUndo, onClose }: ToastProps) {
  const { bottom } = useScreenInsets();
  if (message === null) {
    return null;
  }
  const { text, undo, link, page, stays = link !== undefined } = message;
  const hasControls = undo !== undefined || stays;

  return (
    <XStack
      px={stays ? 12 : 20}
      pt={ROOM_ROUND_IT}
      pb={aboveOther ? ROOM_ROUND_IT : Math.max(LEAST_FOOT, bottom)}
      justify="center"
      pointerEvents="box-none"
    >
      <XStack
        bg="color"
        rounded={20}
        pl={18}
        pr={stays ? 12 : 18}
        py={hasControls ? 4 : 10}
        gap={12}
        items="center"
        shrink={1}
      >
        <YStack shrink={1} py={link === undefined ? 0 : 6}>
          {/* The link goes under the words where both don't fit on one line. */}
          <XStack flexWrap="wrap" columnGap={12} items="center">
            <Paragraph
              color="on-color"
              fontSize={15}
              lineHeight="20px"
              py={page === undefined ? 0 : 6}
              {...LARGEST_TEXT}
            >
              {text}
            </Paragraph>
            {page !== undefined && (
              <RouteLink
                href={page.href}
                py={12}
                fontFamily="body"
                color="on-color"
                {...buttonTextStyle}
                fontSize={15}
                textDecorationLine="underline"
                {...LARGEST_TEXT}
              >
                {page.label}
              </RouteLink>
            )}
          </XStack>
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
              {...LARGEST_TEXT}
            />
          )}
        </YStack>
        {stays && (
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
              {...LARGEST_TEXT}
            >
              Undo
            </Button.Text>
          </Button>
        )}
      </XStack>
    </XStack>
  );
}
