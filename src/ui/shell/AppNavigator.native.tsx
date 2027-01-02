import { Stack, useRouter } from "expo-router";
import { useColorScheme } from "react-native";
import { useTheme } from "tamagui";

import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { themeNameFor } from "../../client/logic/themeName";
import { openNotifiedStory } from "../../client/platform/platformNotificationTap.native";

/**
 * A link or a notification shows its story in the page already open. A second page over it would
 * leave the first one working underneath, and each one more to go back through.
 */
const ONE_STORY_PAGE = (name: string): string => name;

/** The wordmark's font, by the name `platformFonts.native.ts` registers. */
const BRAND_FONT = { fontFamily: "SourceSerif4_600SemiBold" } as const;

/**
 * The iOS native stack: a header, the system back button and swipe back. The home page's title is
 * large on a phone. On a tablet iOS would set it at the screen's edge, away from the page's column. Each
 * route sets its own title. The story has none, so the header stays quiet above it, and neither has a
 * page whose own heading says what it is.
 */
export function AppNavigator() {
  const theme = useTheme();
  const router = useRouter();
  const themeName = themeNameFor(useColorScheme());
  const { kind } = useStoryLayout();
  const title = { color: theme.color.val };

  return (
    <Stack
      screenListeners={{ focus: openNotifiedStory }}
      // No `headerStyle.backgroundColor`: on iOS 26 a set header colour hides the large title.
      screenOptions={{
        // Without it the router tells iOS the header is light, whatever the app's theme.
        headerUserInterfaceStyle: themeName,
        headerTintColor: theme.primary.val,
        headerTitleStyle: title,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: theme.background.val },
      }}
    >
      <Stack.Screen
        name="index"
        options={{
          title: "And then…",
          headerLargeTitleEnabled: kind === "phone",
          headerTitleStyle: { ...title, ...BRAND_FONT },
          headerLargeTitleStyle: { ...title, ...BRAND_FONT },
        }}
      >
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="gearshape"
            accessibilityLabel="Settings"
            tintColor={theme.color.val}
            onPress={() => {
              router.navigate("/settings");
            }}
          />
        </Stack.Toolbar>
      </Stack.Screen>
      <Stack.Screen
        name="settings"
        options={{ title: "Settings", headerBackTitle: "Your stories" }}
      />
      <Stack.Screen
        name="change-name"
        options={{ title: "Change your name", headerBackTitle: "Settings" }}
      />
      <Stack.Screen
        name="[storyId]"
        dangerouslySingular={ONE_STORY_PAGE}
        options={{ title: "", headerBackTitle: "Your stories" }}
      />
      <Stack.Screen
        name="new-story"
        options={{ title: "New story", headerBackTitle: "Your stories" }}
      />
      <Stack.Screen name="continue" options={{ title: "", headerBackTitle: "Your stories" }} />
      <Stack.Screen name="open" options={{ title: "", headerBackTitle: "Your stories" }} />
      <Stack.Screen name="sign-in" options={{ title: "Sign in" }} />
      <Stack.Screen name="+not-found" options={{ title: "", headerBackTitle: "Your stories" }} />
    </Stack>
  );
}
