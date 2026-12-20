import { BottomSheet, RNHostView } from "@expo/ui";
import { useColorScheme } from "react-native";
import {
  Button,
  H2,
  Paragraph,
  ScrollView,
  Spinner,
  TamaguiProvider,
  Theme,
  YStack,
  useTheme,
} from "tamagui";

import { tamaguiConfig } from "../../../tamagui.config";

import type { SuggestionsState } from "../../client/logic/suggestions";
import { themeNameFor } from "../../client/logic/themeName";
import { sectionTitleStyle } from "../shell/textStyles";

interface SuggestionsSheetProps {
  state: SuggestionsState;
  /** Receives the chosen text. The page puts it in the draft; nothing is sent. */
  onPick: (text: string) => void;
  onClose: () => void;
}

/**
 * The suggestions the writer asked for, as separate options in the story's typeface. Render it
 * only while it is open, for the reason `StorySheet` gives. Its first line is a heading, because
 * the web dialog is always named "Bottom sheet" (docs/constraints.md, "@expo/ui").
 */
export function SuggestionsSheet(props: SuggestionsSheetProps) {
  return (
    <Theme name="level2">
      <RaisedSheet {...props} />
    </Theme>
  );
}

function RaisedSheet({ state, onPick, onClose }: SuggestionsSheetProps) {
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
            <YStack gap="4" p="5" items="stretch">
              <H2 {...sectionTitleStyle}>Suggestions</H2>
              {/* Mounted from the start, so a screen reader hears it change when the answer comes. */}
              <Paragraph role="status" color="muted">
                {statusLine(state)}
              </Paragraph>
              {state.type === "loading" && (
                <YStack items="flex-start">
                  <Spinner color="primary" />
                </YStack>
              )}
              {state.type === "failed" && (
                <Paragraph role="alert" color="error">
                  {state.message}
                </Paragraph>
              )}
              {state.type === "shown" && (
                <YStack role="list" aria-label="Suggestions" gap="3">
                  {state.suggestions.map((suggestion, index) => (
                    <YStack key={`${index.toString()}:${suggestion}`} role="listitem">
                      <Button
                        size="xl"
                        variant="outlined"
                        fontFamily="story"
                        onPress={() => {
                          onPick(suggestion);
                        }}
                      >
                        {suggestion}
                      </Button>
                    </YStack>
                  ))}
                </YStack>
              )}
            </YStack>
          </ScrollView>
        </TamaguiProvider>
      </RNHostView>
    </BottomSheet>
  );
}

function statusLine(state: SuggestionsState): string {
  if (state.type === "loading") {
    return "Suggesting…";
  }
  if (state.type === "shown") {
    return "Pick one to start your passage. You can change it before you add it.";
  }

  return "";
}
