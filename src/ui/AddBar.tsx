import { Checkbox, Host } from "@expo/ui";
import type { ReactNode } from "react";
import { KeyboardAvoidingView } from "react-native";
import { Button, Paragraph, XStack, YStack, useTheme } from "tamagui";

import { LengthLine } from "./LengthLine";

interface AddBarProps {
  length: number;
  /** The id the field's `aria-describedby` names. */
  lengthLabelId: string;
  /** False while the passage is empty or too long: the button is disabled and looks it. */
  ready: boolean;
  adding: boolean;
  /** Says the writer's turn ended while they typed, or null while it is theirs. It floats with the bar so the keyboard never covers it. */
  turnPassed: string | null;
  onAdd: () => void;
  newParagraph: { checked: boolean; onChange: (checked: boolean) => void };
  /** The secondary action, such as asking for suggestions. */
  extraAction: ReactNode;
  onHeight: (height: number) => void;
}

/**
 * The passage's length line and its buttons, pinned to the bottom of the screen and lifted above
 * the on-screen keyboard, so "Add to the story" is never hidden behind it. The main action comes
 * first in the tree, so a screen reader reads it before the secondary action; the row is reversed
 * to put the secondary action on the left.
 */
export function AddBar({
  length,
  lengthLabelId,
  ready,
  adding,
  turnPassed,
  onAdd,
  newParagraph,
  extraAction,
  onHeight,
}: AddBarProps) {
  const theme = useTheme();

  return (
    <KeyboardAvoidingView
      behavior="padding"
      pointerEvents="box-none"
      style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
    >
      <YStack pointerEvents="box-none" items="center">
        <YStack
          w="100%"
          maxW="story"
          bg="background"
          borderTopWidth={1}
          borderColor="border-color"
          p="5"
          gap="3"
          onLayout={(event) => {
            onHeight(event.nativeEvent.layout.height);
          }}
        >
          {turnPassed !== null && (
            <Paragraph role="status" color="muted">
              {turnPassed}
            </Paragraph>
          )}
          <LengthLine length={length} labelId={lengthLabelId} />
          {/* On iOS this is a SwiftUI Toggle: only its switch responds to a press, not the label text. */}
          <Host matchContents seedColor={theme.primary.val}>
            <Checkbox
              label="New paragraph"
              value={newParagraph.checked}
              onValueChange={newParagraph.onChange}
            />
          </Host>
          <XStack flexDirection="row-reverse" gap="3" items="center">
            <Button
              size="xl"
              theme="brand"
              grow={1}
              disabled={!ready}
              aria-busy={adding}
              onPress={() => {
                if (!adding) {
                  onAdd();
                }
              }}
            >
              {adding ? "Adding…" : "Add to the story"}
            </Button>
            {extraAction}
          </XStack>
        </YStack>
      </YStack>
    </KeyboardAvoidingView>
  );
}
