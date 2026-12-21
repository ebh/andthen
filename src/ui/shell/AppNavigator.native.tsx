import { Stack } from "expo-router";
import { useTheme } from "tamagui";

import { openNotifiedStory } from "../../client/platform/platformNotificationTap.native";

/**
 * The iOS native stack: a header with a large title, the system back button and swipe back. Each
 * route sets its own title; the story has none, so the story is the page and the header stays
 * quiet above it.
 */
export function AppNavigator() {
  const theme = useTheme();

  return (
    <Stack
      screenListeners={{ focus: openNotifiedStory }}
      // No `headerStyle.backgroundColor`: on iOS 26 a set header colour hides the large title.
      screenOptions={{
        headerTintColor: theme.primary.val,
        headerTitleStyle: { color: theme.color.val },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: theme.background.val },
      }}
    >
      <Stack.Screen name="index" options={{ title: "And then…", headerLargeTitleEnabled: true }} />
      <Stack.Screen name="[storyId]" options={{ title: "", headerBackTitle: "Your stories" }} />
      <Stack.Screen name="sign-in" options={{ title: "Sign in" }} />
      <Stack.Screen name="+not-found" options={{ title: "Not found" }} />
    </Stack>
  );
}
