import { usePreventRemove } from "expo-router";

/** The header's back button, iOS's edge swipe and Android's back all try to remove the screen. */
export function useSystemBackCloses(open: boolean, close: () => void): void {
  usePreventRemove(open, close);
}
