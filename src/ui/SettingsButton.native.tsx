import { Stack } from "expo-router";

/** Opens the page's settings, as the native header's right-hand button. */
/** The native header button takes no ref: the header, not the page, owns its focus. */
export function SettingsButton({ onPress }: { onPress: () => void; buttonRef?: unknown }) {
  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button icon="gearshape" accessibilityLabel="Settings" onPress={onPress} />
    </Stack.Toolbar>
  );
}
