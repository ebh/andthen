import { useSafeAreaInsets } from "react-native-safe-area-context";

export function useScreenInsets(): { top: number; bottom: number } {
  return useSafeAreaInsets();
}
