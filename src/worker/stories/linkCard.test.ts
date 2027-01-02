import { describe, expect, it } from "vitest";

import type { LinkCardRow } from "../db/rows";
import {
  GENERIC_LINK_CARD,
  escapeHtml,
  linkCard,
  linkedStoryId,
  withLinkCardTags,
} from "./linkCard";

const OPENING: LinkCardRow = {
  text: "The lake went missing on a Tuesday.",
  removed: false,
  authorDeleted: false,
  authorSuspended: false,
  starterName: "Ada",
  starterLeft: false,
};

const STORY_URL = new URL("https://app.example/ab3de");

describe("linkedStoryId", () => {
  // Pins which addresses get a card: the same ones the app opens as a story.
  it.each([
    ["/ab3de", "ab3de"],
    ["/ab3de/", "ab3de"],
    ["/AB3DE", "ab3de"],
    ["/legal", "legal"],
  ])("reads the story from %s", (pathname, storyId) => {
    expect(linkedStoryId(pathname)).toBe(storyId);
  });

  it.each(["/", "/ab3d", "/ab3def", "/ab-de", "/ab3de/more", "/x/ab3de", "/%61b3de"])(
    "reads no story from %s",
    (pathname) => {
      expect(linkedStoryId(pathname)).toBeNull();
    },
  );
});

describe("linkCard", () => {
  it("puts the story's words in the title and names its starter", () => {
    expect(linkCard(OPENING)).toEqual({
      title: "The lake went missing on a Tuesday.",
      description: "Ada started a story. Help write what happens next.",
    });
  });

  it("cuts a long opening at a word, with newlines made into spaces", () => {
    const text = `The lake went missing\non a Tuesday. ${"Nobody worried. ".repeat(10)}`;

    expect(linkCard({ ...OPENING, text }).title).toBe(
      "The lake went missing on a Tuesday. Nobody worried. Nobody…",
    );
  });

  it("does not name a starter who has left", () => {
    expect(linkCard({ ...OPENING, starterLeft: true })).toEqual({
      title: "The lake went missing on a Tuesday.",
      description: "Help write what happens next.",
    });
  });

  // Each of these must look like an unknown story: a card that differs would tell which it is.
  it.each([
    ["an unknown story", null],
    ["a removed opening", { ...OPENING, text: "", removed: true }],
    ["a deleted starter", { ...OPENING, authorDeleted: true }],
    ["a suspended starter", { ...OPENING, authorSuspended: true }],
  ])("says nothing about %s", (_case, found) => {
    expect(linkCard(found)).toBe(GENERIC_LINK_CARD);
  });
});

describe("escapeHtml", () => {
  // The words on a card are written by strangers, so each character that can end an attribute or a
  // tag, or start an entity, must arrive as itself.
  it.each([
    ["&", "&amp;"],
    ["<", "&lt;"],
    [">", "&gt;"],
    ['"', "&quot;"],
    ["'", "&#39;"],
    ["&quot;", "&amp;quot;"],
    ['"><script>alert(1)</script>', "&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"],
    ["Zoë 🌊 $& `x` = \\", "Zoë 🌊 $&amp; `x` = \\"],
  ])("escapes %s", (text, escaped) => {
    expect(escapeHtml(text)).toBe(escaped);
  });
});

describe("withLinkCardTags", () => {
  const SHELL = "<html><head><title>And then…</title></head><body></body></html>";

  it("adds the card at the end of the head and leaves the rest as it was", () => {
    const page = withLinkCardTags(SHELL, linkCard(OPENING), STORY_URL) ?? "";

    const [before, after] = SHELL.split("</head>");
    expect(page.startsWith(`${before ?? ""}<meta `)).toBe(true);
    expect(page.endsWith(`">\n</head>${after ?? ""}`)).toBe(true);
    expect(page.split("\n").filter(Boolean).slice(0, -1)).toEqual([
      `<html><head><title>And then…</title><meta property="og:type" content="website">`,
      `<meta property="og:site_name" content="And then">`,
      `<meta property="og:title" content="The lake went missing on a Tuesday.">`,
      `<meta property="og:description" content="Ada started a story. Help write what happens next.">`,
      `<meta property="og:url" content="https://app.example/ab3de">`,
      `<meta property="og:image" content="https://app.example/link-card.png">`,
      `<meta property="og:image:type" content="image/png">`,
      `<meta property="og:image:width" content="1200">`,
      `<meta property="og:image:height" content="630">`,
      `<meta property="og:image:alt" content="And then… Write it together, one turn at a time.">`,
      `<meta name="twitter:card" content="summary_large_image">`,
      `<meta name="twitter:title" content="The lake went missing on a Tuesday.">`,
      `<meta name="twitter:description" content="Ada started a story. Help write what happens next.">`,
      `<meta name="twitter:image" content="https://app.example/link-card.png">`,
      `<meta name="twitter:image:alt" content="And then… Write it together, one turn at a time.">`,
      `<meta name="robots" content="noindex">`,
    ]);
  });

  // `$&`, `$'` and `` $` `` mean something in a replacement string, and `</head>` is where the tags go.
  it("keeps a hostile opening and name inside their attributes", () => {
    const found = { ...OPENING, text: `"></head> $& $' $\` <img src=x>`, starterName: `A"<b>'` };

    const page = withLinkCardTags(SHELL, linkCard(found), STORY_URL) ?? "";

    expect(page).toContain(
      `content="&quot;&gt;&lt;/head&gt; $&amp; $&#39; $\` &lt;img src=x&gt;">`,
    );
    expect(page).toContain(`content="A&quot;&lt;b&gt;&#39; started a story.`);
    expect(page).not.toContain("<img");
    expect(page.split("</head>")).toHaveLength(2);
  });

  it("gives nothing for a page with no head", () => {
    expect(withLinkCardTags("<p>Not the app</p>", GENERIC_LINK_CARD, STORY_URL)).toBeNull();
  });
});
