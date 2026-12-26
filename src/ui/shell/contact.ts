import { Linking } from "react-native";

import { CONTACT_EMAIL } from "../../client/logic/support";

/** Starts a new message to the published contact address. */
export function writeToSupport(): void {
  void Linking.openURL(`mailto:${CONTACT_EMAIL}`);
}
