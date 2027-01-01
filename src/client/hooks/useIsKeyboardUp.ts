import { useWindowDimensions } from "react-native";

import { isShortForPad } from "../logic/storyLayout";
import { keyboardHeight } from "../platform/platformKeyboard";
import { useStore } from "./useStore";
import { useStoryLayout } from "./useStoryLayout";

/**
 * Whether a tablet's page has to make way for the on-screen keyboard. A browser reports no height
 * for its keyboard, so there a tablet's window left shorter than a tablet's stands for one.
 */
export function useIsKeyboardUp(): boolean {
  const { kind } = useStoryLayout();
  const { height } = useWindowDimensions();
  const reported = useStore(keyboardHeight) > 0;

  return reported || (kind === "pad" && isShortForPad(height));
}
