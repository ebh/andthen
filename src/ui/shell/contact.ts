import { Linking } from "react-native";

import { CONTACT_EMAIL } from "./ContactLink";

/** Starts a new message to the published contact address. */
export function writeToSupport(): void {
  void Linking.openURL(`mailto:${CONTACT_EMAIL}`);
}
