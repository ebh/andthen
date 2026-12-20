import { Slot } from "expo-router";

/** The browser's own history and URLs navigate, so the routes render in place with no chrome. */
export function AppNavigator() {
  return <Slot />;
}
