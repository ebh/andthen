/** The address a story is shared at, which opens the story in a browser. */
export function inviteLinkUrl(storyId: string): string {
  return `${window.location.origin}/${storyId}`;
}
