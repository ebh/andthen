import { Platform, Share } from "react-native";

import { shareContent } from "../logic/inviteLink";

export const shareLinkLabel = "Share invite link";

export function shareLinkFailed(_link: string): { text: string } {
  return { text: "Couldn’t open the share sheet. Try again." };
}

/** Opens the system share sheet. The sheet confirms for itself, so nothing is left to confirm. Throws if it can't open. */
export async function shareLink(url: string): Promise<{ copied: boolean }> {
  await Share.share(shareContent(url, Platform.OS));

  return { copied: false };
}
