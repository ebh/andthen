import { isWeb } from "tamagui";

import { storyLayout, type StoryLayout } from "../logic/storyLayout";
import { useLayoutSize } from "../platform/platformLayoutSize";
import { useFontScale } from "./useFontScale";

export function useStoryLayout(): StoryLayout {
  const { width, height } = useLayoutSize();

  return storyLayout({ isWeb, width, height, textScale: useFontScale() });
}
