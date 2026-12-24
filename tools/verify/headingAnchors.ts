import { dirname, join, normalize } from "node:path/posix";

/** A link to a heading: the Markdown file that holds the link, the file it points at and the anchor. */
export type AnchorReference = { source: string; target: string; anchor: string };

const LINK_WITH_ANCHOR = /\]\(\s*([^)\s#]*)#([^)\s]+)(?:\s+"[^"]*")?\s*\)/g;
const CODE_WITH_ANCHOR = /`([^`\s#]+\.md)#([^`\s]+)`/g;

/** The anchors GitHub gives a file's headings. A repeated heading gets `-1`, `-2` and so on. */
export function headingAnchors(markdown: string): Set<string> {
  const anchors = new Set<string>();
  const timesSeen = new Map<string, number>();

  for (const line of linesOutsideFences(markdown)) {
    const heading = /^#{1,6}\s+(.+?)\s*$/.exec(line)?.[1];
    if (heading !== undefined) {
      const slug = slugOf(heading);
      const seen = timesSeen.get(slug) ?? 0;
      timesSeen.set(slug, seen + 1);
      anchors.add(seen === 0 ? slug : `${slug}-${String(seen)}`);
    }
  }

  return anchors;
}

/**
 * The references to a heading in a Markdown file of this repository. A link is relative to the file
 * that holds it, and a path in backticks starts at the repository root.
 */
export function anchorReferences(markdown: string, source: string): AnchorReference[] {
  const references: AnchorReference[] = [];

  for (const line of linesOutsideFences(markdown)) {
    for (const [, target = "", anchor = ""] of line.matchAll(CODE_WITH_ANCHOR)) {
      references.push({ source, target, anchor });
    }
    for (const [, link = "", anchor = ""] of line
      .replace(/`[^`]*`/g, "")
      .matchAll(LINK_WITH_ANCHOR)) {
      if (!/^[a-z][a-z0-9+.-]*:/i.test(link)) {
        const target = link === "" ? source : targetOfLink(link, source);
        references.push({ source, target, anchor });
      }
    }
  }

  return references;
}

/** The references whose target is not a known Markdown file or has no such heading. */
export function findDeadAnchors(
  references: readonly AnchorReference[],
  anchorsByFile: ReadonlyMap<string, ReadonlySet<string>>,
): AnchorReference[] {
  return references.filter(({ target, anchor }) => anchorsByFile.get(target)?.has(anchor) !== true);
}

function targetOfLink(link: string, source: string): string {
  return link.startsWith("/") ? normalize(link.slice(1)) : normalize(join(dirname(source), link));
}

function slugOf(heading: string): string {
  return heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

function linesOutsideFences(markdown: string): string[] {
  let inFence = false;

  return markdown.split("\n").filter((line) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;

      return false;
    }

    return !inFence;
  });
}
