import type { Ref } from "react";
import { Button, type TamaguiElement } from "tamagui";

/** Opens the page's settings. On the web it sits at the top right of the page. */
export function SettingsButton({
  onPress,
  buttonRef,
}: {
  onPress: () => void;
  buttonRef: Ref<TamaguiElement>;
}) {
  return (
    <Button ref={buttonRef} size="xl" variant="quiet" aria-label="Settings" onPress={onPress}>
      <Button.Text fontSize="2xl">⚙</Button.Text>
    </Button>
  );
}
