import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

import { findBrokenLinks } from "./brokenLinks.ts";

// These pin that a linkinator upgrade or a config change can't turn a broken link into a silent
// pass.

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

/** A temporary folder holding `files`, each path relative to it. */
function folderWith(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "links-"));
  roots.push(root);

  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }

  return root;
}

function linkTo(...targets: string[]): string {
  return targets.map((target) => `<a href="${target}">link</a>`).join("");
}

/** A built site with the file and folder pair that every legal document has. */
function site(files: Record<string, string>): string {
  return folderWith({
    "index.html": "",
    "legal/privacy-policy.html": '<h2 id="data">Data</h2>',
    "legal/privacy-policy/v1.html": "",
    ...files,
  });
}

async function brokenLinksOf(files: Record<string, string>): Promise<string[]> {
  const { brokenLinks } = await findBrokenLinks(site(files));

  return brokenLinks;
}

describe("findBrokenLinks", () => {
  it.each([
    "/",
    "/support",
    "/support.html",
    "/docs/foo",
    "/docs",
    "/legal/privacy-policy",
    "/legal/privacy-policy?from=app",
    "/legal/privacy-policy#data",
    "/legal/privacy-policy#top",
    "/icon.svg",
    "docs/foo",
    "https://andthen.page",
    "https://andthen.page/support",
    "https://app.andthen.page/",
    "https://app.andthen.page/legal/privacy-policy#data",
    "http://app.andthen.page/support",
    "//andthen.page/support",
    "/settings",
    "/sign-in?from=support",
    "https://app.andthen.page/settings",
  ])("passes a link to %s", async (target) => {
    expect(
      await brokenLinksOf({
        "support.html": "",
        "docs/index.html": "",
        "docs/foo.html": "",
        "icon.svg": "<svg/>",
        "page.html": linkTo(target),
      }),
    ).toEqual([]);
  });

  it.each([
    ["/missing", "missing (404)"],
    ["/legal", "legal (404)"],
    ["/setting", "setting (404)"],
    ["/settings/account", "settings/account (404)"],
    ["/_layout", "_layout (404)"],
    ["/legal/privacy-policy/v2", "legal/privacy-policy/v2.html (404)"],
    ["missing", "missing (404)"],
    ["/missing.png", "missing.png (404)"],
    ["/legal/privacy-policy#nope", "legal/privacy-policy.html#nope (no such #fragment)"],
    ["#nope", "page.html#nope (no such #fragment)"],
    ["https://andthen.page/missing", "missing (404)"],
    ["https://app.andthen.page/missing", "missing (404)"],
    ["http://andthen.page/missing", "missing (404)"],
    ["//app.andthen.page/missing", "missing (404)"],
    [
      "https://app.andthen.page/legal/privacy-policy#nope",
      "legal/privacy-policy.html#nope (no such #fragment)",
    ],
  ])("fails a link to %s", async (target, reported) => {
    expect(await brokenLinksOf({ "page.html": linkTo(target) })).toEqual([
      `page.html: ${reported}`,
    ]);
  });

  it("fails a document's address when only its folder of versions was built", async () => {
    const folder = folderWith({
      "legal/privacy-policy/v1.html": linkTo("/legal/privacy-policy"),
    });

    const { brokenLinks } = await findBrokenLinks(folder);

    expect(brokenLinks).toEqual(["legal/privacy-policy/v1.html: legal/privacy-policy.html (404)"]);
  });

  it("resolves a relative link against the page's clean address", async () => {
    expect(
      await brokenLinksOf({
        "docs/index.html": linkTo("foo"),
        "docs/foo.html": linkTo("bar"),
        "docs/bar.html": "",
      }),
    ).toEqual([]);
  });

  it.each(["/old", "/old.html", "/old?from=app", "https://andthen.page/old"])(
    "follows a redirect from %s to a page that is there",
    async (target) => {
      expect(
        await brokenLinksOf({
          _redirects: "# Moved.\n\n/old /docs/new 301\n/old.html /docs/new 301\n",
          "docs/new.html": "",
          "page.html": linkTo(target),
        }),
      ).toEqual([]);
    },
  );

  it.each([
    ["/old", "docs/new (404)"],
    ["/older", "older (404)"],
    ["/old-html", "old-html (404)"],
  ])(
    "fails a link to %s when the redirect leads nowhere or is not for it",
    async (target, reported) => {
      expect(
        await brokenLinksOf({
          _redirects: "/old /docs/new 301\n/old.html /docs/new 301\n",
          "page.html": linkTo(target),
        }),
      ).toEqual([`page.html: ${reported}`]);
    },
  );

  it.each(["/old/* /docs/:splat 301", "/old /docs/new", "/old /docs/new 302"])(
    "throws on a redirect it can't follow: %s",
    async (line) => {
      await expect(findBrokenLinks(site({ _redirects: line }))).rejects.toThrow(line);
    },
  );

  // Neither host resolves, so a request to one would be reported.
  it.each([
    "https://example.invalid/missing",
    "https://andthen.page.example.invalid/missing",
    "mailto:support@andthen.page",
  ])("leaves %s unchecked", async (target) => {
    expect(await brokenLinksOf({ "page.html": linkTo(target) })).toEqual([]);
  });

  it("throws when the folder is missing", async () => {
    await expect(findBrokenLinks(join(folderWith({}), "dist"))).rejects.toThrow("legal");
  });

  it("throws when there are no legal pages to check", async () => {
    await expect(findBrokenLinks(folderWith({ "index.html": "" }))).rejects.toThrow("legal");
  });
});

describe("pnpm links:check", () => {
  const script = fileURLToPath(new URL("checkLinks.ts", import.meta.url));

  function run(files: Record<string, string>): { status: number | null; stderr: string } {
    return spawnSync(process.execPath, [script], { cwd: folderWith(files), encoding: "utf8" });
  }

  it("exits non-zero and names the page of each broken link", () => {
    const { status, stderr } = run({ "dist/legal/terms.html": linkTo("/missing") });

    expect({ status, stderr }).toEqual({
      status: 1,
      stderr: "Broken links:\n  legal/terms.html: missing (404)\n",
    });
  });

  it("exits non-zero when nothing was built", () => {
    expect(run({}).status).not.toBe(0);
  });
});
