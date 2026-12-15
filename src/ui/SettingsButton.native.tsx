import { Stack } from "expo-router";

/** Opens the page's settings, as the native header's right-hand button. */
export function SettingsButton({ onPress }: { onPress: () => void }) {
  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button icon="gearshape" accessibilityLabel="Settings" onPress={onPress} />
    </Stack.Toolbar>
  );
}
