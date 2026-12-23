import type { BottomSheetProps } from "@expo/ui";
import { ignoreSafeArea } from "@expo/ui/swift-ui/modifiers";

/** Lets a list run to the bottom edge; without it, the list ends in a hard line above an empty band. */
export const sheetReach: Pick<BottomSheetProps, "modifiers"> = {
  modifiers: [ignoreSafeArea({ regions: "container", edges: "bottom" })],
};
