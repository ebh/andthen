import { Stack } from "expo-router";
import { useTheme } from "tamagui";

/**
 * Sets the header back for a page shown where the story was. The router keeps what `PageBar` set: a
 * clear header holding the turn bar, or no header at all, and so no way back. It paints a header that
 * is not clear white, in dark mode too, so this one is given the page's colour.
 */
export function PlainHeader() {
  const theme = useTheme();

  return (
    <Stack.Screen options={{ ...PLAIN, headerStyle: { backgroundColor: theme.background.val } }} />
  );
}

const PLAIN = {
  headerShown: true,
  headerTransparent: false,
  headerBackButtonDisplayMode: "default",
  headerTitle: "",
} as const;
