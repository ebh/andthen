import type { BottomSheetProps } from "@expo/ui";

/** Only a store app's sheet stops short of the bottom of the screen. */
export const sheetReach: Pick<BottomSheetProps, "modifiers"> = {};
