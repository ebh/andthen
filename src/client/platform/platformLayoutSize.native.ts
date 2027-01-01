import { useWindowDimensions } from "react-native";

/** The window's size, which a store app's keyboard leaves as it is. */
export function useLayoutSize(): { width: number; height: number } {
  return useWindowDimensions();
}
