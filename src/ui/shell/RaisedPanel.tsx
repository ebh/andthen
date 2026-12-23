import { BottomSheet, RNHostView } from "@expo/ui";
import { useState, type ReactNode, type RefObject } from "react";
import { Modal, useColorScheme, useWindowDimensions } from "react-native";
import { ScrollView, TamaguiProvider, Theme, YStack, isWeb, useTheme } from "tamagui";

import { tamaguiConfig } from "../../../tamagui.config";
import { themeNameFor } from "../../client/logic/themeName";
import { panelWidth } from "../../client/logic/panelWidth";
import { useFontScale } from "../../client/hooks/useFontScale";
import { focusHeadingIn, focusIfLost } from "../../client/platform/platformFocus";
import { readySheetDialog } from "../../client/platform/platformSheetDialog";
import { AnnouncementRegion } from "./AnnouncementRegion";
import { sheetReach } from "./sheetReach";
import { useScreenInsets } from "./useScreenInsets";

export interface PanelContent {
  title: string;
  tall: boolean;
  /** What the panel is showing. A new value starts again at the top. */
  showing: string;
  header: ReactNode;
  body: ReactNode;
  /** Shown under the content of a sheet, and at the bottom of the screen under a panel. */
  foot?: ReactNode;
}

interface RaisedPanelProps {
  shape: "sheet" | "panel";
  /** Null closes it. */
  content: PanelContent | null;
  onClose: () => void;
  /** Takes focus if the panel goes with it, such as when what it shows is over. */
  opener?: RefObject<unknown>;
}

interface ShapeProps {
  content: PanelContent;
  open: boolean;
  onClose: () => void;
  goneRef: (node: unknown) => void;
}

const SHEET_FRACTION = 0.7;
/** On iOS a sheet is never shorter than its content, so content that has a height cannot scroll. */
const sheetContentPlace = isWeb
  ? ({ flex: 1 } as const)
  : ({ position: "absolute", t: 0, b: 0, l: 0, r: 0 } as const);
const FOCUS_RING_ROOM = 4;
const PANEL_TOP = 84;
const PANEL_MAX_FRACTION = 0.78;
/** Under a panel, for the message its foot may hold. */
const PANEL_FOOT_ROOM = 92;

/**
 * What a page opens over itself. The web sheet is drawn only while it is open: it never unmounts
 * after it closes, and its overlay then blocks the page (#365). A store app's sheet slides away, so
 * it keeps what it last showed until it has gone. `header` starts with a heading, which takes the
 * first focus on the web.
 */
export function RaisedPanel({ shape, content, onClose, opener }: RaisedPanelProps) {
  const [lastShown, setLastShown] = useState(content);
  const [goneRef] = useState(() => (node: unknown) => {
    if (node === null) {
      // The page takes no focus until the panel over it has gone.
      setTimeout(() => {
        focusIfLost(() => opener?.current);
      });
    }
  });
  if (content !== null && content !== lastShown) {
    setLastShown(content);
  }

  const slidesAway = shape === "sheet" && !isWeb;
  const shown = content ?? (slidesAway ? lastShown : null);
  if (shown === null) {
    return null;
  }

  const Shape = shape === "sheet" ? Sheet : Panel;

  return (
    <Theme name="level2">
      <Shape content={shown} open={content !== null} onClose={onClose} goneRef={goneRef} />
    </Theme>
  );
}

function Sheet({ content, open, onClose, goneRef }: ShapeProps) {
  const { title, tall, showing, header, body, foot } = content;
  const theme = useTheme();
  const scrim = tamaguiConfig.themes[`${themeNameFor(useColorScheme())}_scrim`].background.val;
  const { bottom } = useScreenInsets();
  // The web's full sheet reaches the very top of the window, where nothing shows it can be closed.
  const full = isWeb ? { fraction: 0.93 } : "full";

  return (
    <BottomSheet
      isPresented={open}
      onDismiss={onClose}
      snapPoints={tall ? [full] : [{ fraction: SHEET_FRACTION }, full]}
      containerColor={theme.background.val}
      contentPadding={0}
      {...sheetReach}
    >
      <RNHostView>
        <Portalled>
          <YStack
            {...sheetContentPlace}
            pt={isWeb ? FOCUS_RING_ROOM : 24}
            ref={(node) => {
              readySheetDialog(node, { title, scrim });
            }}
          >
            <YStack px={20} ref={goneRef}>
              {header}
            </YStack>
            <ScrollView
              key={showing}
              flex={1}
              contentContainerStyle={{ paddingBottom: 24 + bottom }}
            >
              <YStack px={20}>{body}</YStack>
            </ScrollView>
            {foot}
            <AnnouncementRegion />
          </YStack>
        </Portalled>
      </RNHostView>
    </BottomSheet>
  );
}

function Panel({ content, onClose, goneRef }: ShapeProps) {
  const { title, showing, header, body, foot } = content;
  const { width, height } = useWindowDimensions();
  const textScale = useFontScale();

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Portalled>
        <YStack flex={1} items="center" pt={PANEL_TOP}>
          <YStack
            position="absolute"
            t={0}
            l={0}
            r={0}
            b={0}
            theme="scrim"
            bg="background"
            opacity={0.12}
            onPress={onClose}
          />
          <YStack
            ref={goneRef}
            position="relative"
            w={panelWidth(width, textScale)}
            maxH={Math.min(height * PANEL_MAX_FRACTION, height - PANEL_TOP - PANEL_FOOT_ROOM)}
            bg="background"
            rounded={18}
            borderWidth={1}
            borderColor="soft"
            boxShadow="0 20px 60px rgba(0, 0, 0, 0.25)"
            pt={18}
            overflow="hidden"
          >
            <YStack key={title} px={20} ref={focusHeadingIn}>
              {header}
            </YStack>
            <ScrollView key={showing} contentContainerStyle={{ paddingBottom: 22 }}>
              <YStack px={20}>{body}</YStack>
            </ScrollView>
          </YStack>
          <YStack position="absolute" b={0} l={0} r={0} pointerEvents="box-none">
            {foot}
          </YStack>
          <AnnouncementRegion />
        </YStack>
      </Portalled>
    </Modal>
  );
}

// Both are drawn outside the page, so on the web outside the provider's font and theme classes.
function Portalled({ children }: { children: ReactNode }) {
  const scheme = useColorScheme();

  return (
    // A subtree root leaves the page's own theme alone. Without it the page behind turns this colour.
    <TamaguiProvider
      isSubtreeRoot
      config={tamaguiConfig}
      defaultTheme={`${themeNameFor(scheme)}_level2`}
    >
      {children}
    </TamaguiProvider>
  );
}
