import { useWindowDimensions } from "react-native";
import { isWeb } from "tamagui";

/** Always 1 in a browser, which scales the whole page itself. */
export function useFontScale(): number {
  const { fontScale } = useWindowDimensions();

  return isWeb ? 1 : fontScale;
}
