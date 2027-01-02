/**
 * The link card: what a chat shows for a story's link. It is tags in the page's head that preview
 * crawlers read without running the app. The words in them are written by strangers, and a chat
 * keeps what it was sent, so a card shows no more than the invite page does.
 */
import { LINK_CARD_IMAGE_PATH } from "../../shared/linkCardImage.ts";
import { normaliseStoryId } from "../../shared/validation.ts";
import type { LinkCardRow } from "../db/rows";
import { excerpt } from "../push/turnNotification";

export interface LinkCard {
  title: string;
  description: string;
}

/** The card of a story there is nothing to say about. It tells nobody whether the story exists. */
export const GENERIC_LINK_CARD: LinkCard = {
  title: "And then…",
  description: "Write it together, one turn at a time.",
};

const PICTURE_TEXT = "And then… Write it together, one turn at a time.";

/** The story ID in a story page's address, or null for any other page. */
export function linkedStoryId(pathname: string): string | null {
  const [, segment] = /^\/([^/]+)\/?$/.exec(pathname) ?? [];

  return segment === undefined ? null : normaliseStoryId(segment);
}

/**
 * The card of a story, from its opening; null for an unknown ID. A starter who has left is not named,
 * because the invite page names only the writers still in the story.
 */
export function linkCard(found: LinkCardRow | null): LinkCard {
  if (found === null || found.removed || found.authorDeleted || found.authorSuspended) {
    return GENERIC_LINK_CARD;
  }

  const invitation = "Help write what happens next.";

  return {
    // Messages shows the title and not the description, so the story's words are the title.
    title: excerpt(found.text),
    description: found.starterLeft
      ? invitation
      : `${found.starterName} started a story. ${invitation}`,
  };
}

/**
 * The app's page with a card's tags at the end of its head, or null when the page has no head to
 * put them in. `url` is the story's address on the origin that serves it.
 */
export function withLinkCardTags(html: string, card: LinkCard, url: URL): string | null {
  const headEnd = html.indexOf("</head>");
  if (headEnd === -1) {
    return null;
  }

  // Spliced, not `replace`d: a replacement string would expand `$&` and the like in the words.
  return `${html.slice(0, headEnd)}${linkCardTags(card, url)}${html.slice(headEnd)}`;
}

function linkCardTags({ title, description }: LinkCard, url: URL): string {
  const image = new URL(LINK_CARD_IMAGE_PATH, url).href;
  const properties = {
    "og:type": "website",
    "og:site_name": "And then",
    "og:title": title,
    "og:description": description,
    "og:url": url.href,
    "og:image": image,
    "og:image:type": "image/png",
    "og:image:width": "1200",
    "og:image:height": "630",
    "og:image:alt": PICTURE_TEXT,
  };
  const names = {
    "twitter:card": "summary_large_image",
    "twitter:title": title,
    "twitter:description": description,
    "twitter:image": image,
    "twitter:image:alt": PICTURE_TEXT,
    // A story is for the people who are sent its link, not for search results.
    robots: "noindex",
  };

  return [
    ...Object.entries(properties).map(([property, content]) =>
      metaTag("property", property, content),
    ),
    ...Object.entries(names).map(([name, content]) => metaTag("name", name, content)),
  ].join("");
}

function metaTag(attribute: "property" | "name", key: string, content: string): string {
  return `<meta ${attribute}="${key}" content="${escapeHtml(content)}">\n`;
}

const HTML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Text made safe to put between the quotes of an HTML attribute, or between two tags. */
export function escapeHtml(text: string): string {
  return text.replaceAll(/[&<>"']/g, (character) => HTML_ENTITIES[character] ?? character);
}
