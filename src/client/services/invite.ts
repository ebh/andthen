import { inviteLinkUrl } from "../logic/inviteLink";
import { shareLink, shareLinkFailed } from "../platform/platformShareLink";

/** What to say once the invite link has been shared, or null when the share sheet said it. */
export async function invite(storyId: string): Promise<{ text: string; link?: string } | null> {
  const link = inviteLinkUrl(storyId);
  try {
    const { copied } = await shareLink(link);

    return copied ? { text: "Link copied." } : null;
  } catch {
    return shareLinkFailed(link);
  }
}
