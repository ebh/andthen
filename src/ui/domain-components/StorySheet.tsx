import { BottomSheet, RNHostView } from "@expo/ui";
import { useColorScheme } from "react-native";
import {
  Button,
  H2,
  Paragraph,
  ScrollView,
  TamaguiProvider,
  Theme,
  YStack,
  useTheme,
} from "tamagui";

import { tamaguiConfig } from "../../../tamagui.config";

import { describeTimeLeft } from "../../client/logic/format";
import { canSkipTurn, skipLabel, turnHolder } from "../../client/logic/storyRules";
import { themeNameFor } from "../../client/logic/themeName";
import type { StoryView } from "../../shared/api";
import { ContactLink } from "../shell/ContactLink";
import { InstallButton } from "../shell/InstallButton";
import { TurnAlertsSwitch } from "./TurnAlertsSwitch";
import { TurnOrder } from "./TurnOrder";
import { sectionTitleStyle } from "../shell/textStyles";

interface StorySheetProps {
  onClose: () => void;
  view: StoryView;
  now: number;
  skipping: boolean;
  /** Why the last skip failed, shown under the skip button. */
  skipError: string | null;
  onSkip: () => void;
  /** The invite link and the leave button, which the page places. */
  footer: React.ReactNode;
}

/**
 * Everything about the story that is not the story: the turn order and time left, a skip button
 * when the server would accept one, notifications, contact, and the invite link and leaving that
 * `footer` carries. Render it only while it is open: the web sheet never unmounts after it closes,
 * and its overlay then blocks the page (#365). On the web its dialog is always named "Bottom
 * sheet" (docs/constraints.md, "@expo/ui"), so the first line is a heading that says what it
 * holds.
 */
export function StorySheet(props: StorySheetProps) {
  return (
    <Theme name="level2">
      <RaisedSheet {...props} />
    </Theme>
  );
}

function RaisedSheet({ onClose, view, now, skipping, skipError, onSkip, footer }: StorySheetProps) {
  const holder = turnHolder(view);
  const theme = useTheme();
  const scheme = useColorScheme();

  return (
    <BottomSheet
      isPresented
      onDismiss={onClose}
      snapPoints={["half", "full"]}
      containerColor={theme.background.val}
    >
      <RNHostView>
        {/* The web sheet is portalled to <body>, outside the provider's font and theme classes. */}
        <TamaguiProvider config={tamaguiConfig} defaultTheme={`${themeNameFor(scheme)}_level2`}>
          <ScrollView>
            <YStack gap="6" p="5" items="flex-start">
              <H2 {...sectionTitleStyle}>The story</H2>
              <YStack gap="2" items="flex-start">
                {view.turn.endsAt !== null && (
                  <Paragraph color="muted">{describeTimeLeft(view.turn.endsAt, now)}</Paragraph>
                )}
                <TurnOrder view={view} />
                {canSkipTurn(view) && (
                  <>
                    <Button size="xl" variant="outlined" disabled={skipping} onPress={onSkip}>
                      {skipLabel(skipping, holder?.displayName ?? null)}
                    </Button>
                    <Paragraph role="alert" minH="6" color="error">
                      {skipError}
                    </Paragraph>
                  </>
                )}
              </YStack>
              <YStack gap="4" items="flex-start">
                <TurnAlertsSwitch />
                <InstallButton />
              </YStack>
              {footer}
              <ContactLink />
            </YStack>
          </ScrollView>
        </TamaguiProvider>
      </RNHostView>
    </BottomSheet>
  );
}
