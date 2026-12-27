import { readdirSync } from "node:fs";
import { check, LinkState } from "linkinator";

export type LinkReport = { linkCount: number; brokenLinks: string[] };

/**
 * Checks every link on every HTML page in the built site at `folder`, against its files only.
 * Cloudflare's single-page fallback answers a missing path with `index.html` and a 200, so asking
 * the live site would pass a broken link. Links to other sites are not checked. A link to a screen
 * of the app passes when `src/app/` has a route of that name.
 *
 * Throws when `folder` has no legal pages, so that it never passes having checked nothing.
 */
export async function findBrokenLinks(folder: string): Promise<LinkReport> {
  // One port per process, so that checks in two worktrees can run at once. Linux and macOS hand out
  // ports from 32768 up to outgoing connections.
  const port = 20_000 + (process.pid % 12_000);
  const local = `http://127.0.0.1:${port.toString()}`;

  const { links } = await check({
    path: ["legal/**/*.html", "**/*.html"],
    serverRoot: folder,
    port,
    cleanUrls: true,
    checkFragments: true,
    // linkinator skips before it rewrites, so our own absolute links must get through here.
    linksToSkip: [
      String.raw`^https?://(?!127\.0\.0\.1:${port.toString()}/|(app\.)?andthen\.page([/?#]|$))`,
    ],
    urlRewriteExpressions: [
      { pattern: /^https?:\/\/(app\.)?andthen\.page(?=[/?#]|$)/, replacement: local },
      // The app shows its own screens, from `index.html`.
      {
        pattern: new RegExp(`^${local}/(${appScreens().join("|")})(?=[?#]|$)`),
        replacement: `${local}/`,
      },
      // A legal document is a page beside a folder of the same name, and linkinator serves the
      // folder.
      {
        pattern: /^(http:\/\/127\.0\.0\.1:\d+\/legal\/(?:[^?#]*\/)?[^/.?#]+)(?=[?#]|$)/,
        replacement: "$1.html",
      },
    ],
  });

  return {
    linkCount: links.filter((link) => link.state !== LinkState.SKIPPED).length,
    brokenLinks: links
      .filter((link) => link.state === LinkState.BROKEN)
      .map(({ parent = "", url, status = 0 }) => {
        const reason = status === 200 ? "no such #fragment" : status.toString();

        return `${parent}: ${url} (${reason})`;
      }),
  };
}

/** The screens at a fixed address, such as `settings`. Every other route's name has a symbol in it. */
function appScreens(): string[] {
  return readdirSync(new URL("../../src/app/", import.meta.url)).flatMap(
    (file) => /^([a-z-]+)\.tsx$/.exec(file)?.[1] ?? [],
  );
}
