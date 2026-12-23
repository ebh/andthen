/** The words of the share button, and what it does with a link. The store apps get `platformShareLink.native.ts`. */
export const shareLinkLabel = "Copy invite link";

/** A browser that refuses once refuses again, so the link is there to select. */
export function shareLinkFailed(link: string): { text: string; link: string } {
  return { text: "Couldn’t copy. Select the link and copy it yourself.", link };
}

/** Copies the link to the clipboard, so there is always something to confirm. Throws if the browser refuses. */
export async function shareLink(url: string): Promise<{ copied: boolean }> {
  await navigator.clipboard.writeText(url);

  return { copied: true };
}
