/**
 * Everything that is not the API is the web app's static files. A story's page is the app shell, with
 * the story's link card added for a caller with no cookie. Opening a story must never depend on its
 * card, so any failure or slow lookup sends the shell as it is.
 */
import type { Context } from "hono";

import { LINK_CARD_TIMEOUT_MS } from "../config";
import { loadLinkCardOpening } from "../db/storyRepo";
import { linkCard, linkedStoryId, withLinkCardTags } from "../stories/linkCard";
import { within } from "../stories/within";

export async function servePage(c: Context<{ Bindings: Env }>): Promise<Response> {
  const request = c.req.raw;
  const address = new URL(request.url);
  const storyId = linkedStoryId(address.pathname);
  // A browser with a cookie may belong to someone who has blocked the starter, whose words must then
  // not be in their page. A chat app's preview crawler sends none.
  if (storyId === null || request.method !== "GET" || request.headers.has("Cookie")) {
    return c.env.ASSETS.fetch(request);
  }

  // A conditional request would be answered 304 with no body to add the card to, and the browser
  // would go on showing a card it kept, of a passage that may since have been removed.
  const headers = new Headers(request.headers);
  headers.delete("If-None-Match");
  headers.delete("If-Modified-Since");
  headers.delete("Range");
  const shell = await c.env.ASSETS.fetch(new Request(request, { headers }));
  if (!shell.ok || shell.headers.get("Content-Type")?.startsWith("text/html") !== true) {
    return shell;
  }

  try {
    const found = await within(loadLinkCardOpening(c.env.DB, storyId), LINK_CARD_TIMEOUT_MS);
    const page = withLinkCardTags(
      await shell.clone().text(),
      linkCard(found),
      new URL(`/${storyId}`, address),
    );
    if (page === null) {
      return shell;
    }

    const tagged = new Headers(shell.headers);
    tagged.delete("Content-Length");
    tagged.delete("ETag");

    return new Response(page, { status: shell.status, headers: tagged });
  } catch (error) {
    console.error("Could not add the link card", error);

    return shell;
  }
}
