import { useWindowDimensions } from "react-native";
import { isWeb } from "tamagui";

import { storyLayout, type StoryLayout } from "../logic/storyLayout";
import { useFontScale } from "./useFontScale";

export function useStoryLayout(): StoryLayout {
  const { width, height } = useWindowDimensions();

  return storyLayout({ isWeb, width, height, textScale: useFontScale() });
}
