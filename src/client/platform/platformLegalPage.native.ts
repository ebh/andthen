import { openBrowserAsync } from "expo-web-browser";
import { Linking } from "react-native";

/** Opens in a browser over the app, so that the reader never leaves what they were agreeing to. */
export const openLegalPage: ((url: string) => void) | null = (url) => {
  // The system refuses a second in-app browser while one is up; the system browser still shows it.
  void openBrowserAsync(url).catch(() => Linking.openURL(url));
};
