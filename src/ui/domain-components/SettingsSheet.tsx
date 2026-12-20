import { BottomSheet, RNHostView } from "@expo/ui";
import { useId } from "react";
import { useColorScheme } from "react-native";
import {
  H2,
  Label,
  ScrollView,
  Switch,
  TamaguiProvider,
  Theme,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

import { tamaguiConfig } from "../../../tamagui.config";

import { themeNameFor } from "../../client/logic/themeName";
import { sectionTitleStyle } from "../shell/textStyles";

interface SettingsSheetProps {
  onClose: () => void;
  showAuthors: boolean;
  onShowAuthorsChange: (show: boolean) => void;
}

/** The reader's own settings for this page. Render it only while it is open, as `StorySheet` says. */
export function SettingsSheet(props: SettingsSheetProps) {
  return (
    <Theme name="level2">
      <RaisedSheet {...props} />
    </Theme>
  );
}

function RaisedSheet({ onClose, showAuthors, onShowAuthorsChange }: SettingsSheetProps) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const switchId = useId();

  return (
    <BottomSheet
      isPresented
      onDismiss={onClose}
      snapPoints={["half", "full"]}
      containerColor={theme.background.val}
    >
      <RNHostView>
        <TamaguiProvider config={tamaguiConfig} defaultTheme={`${themeNameFor(scheme)}_level2`}>
          <ScrollView>
            <YStack gap="6" p="5" items="flex-start">
              <H2 {...sectionTitleStyle}>Settings</H2>
              <XStack items="center" gap="3">
                <Label htmlFor={switchId}>Show authors</Label>
                <Switch
                  id={switchId}
                  size="xl"
                  native="mobile"
                  nativeProps={{ accessibilityLabel: "Show authors" }}
                  checked={showAuthors}
                  onCheckedChange={onShowAuthorsChange}
                >
                  <Switch.Thumb />
                </Switch>
              </XStack>
            </YStack>
          </ScrollView>
        </TamaguiProvider>
      </RNHostView>
    </BottomSheet>
  );
}
