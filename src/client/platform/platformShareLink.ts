/** The words of the share button, and what it does with a link. The store apps get `platformShareLink.native.ts`. */
export const shareLinkLabel = "Copy link";

export const shareLinkFailedMessage = "Couldn’t copy. Select the link and copy it yourself.";

/** Copies the link to the clipboard, so there is always something to confirm. Throws if the browser refuses. */
export async function shareLink(url: string): Promise<{ copied: boolean }> {
  await navigator.clipboard.writeText(url);

  return { copied: true };
}
