import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Eleventy } from "@11ty/eleventy";
import { marked } from "marked";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { legalDocumentPath } from "../../../src/shared/legalDocuments.ts";
import { legalPages, legalPageTitle, legalVersionList } from "../../../src/shared/legalPages.ts";

const projectFolder = process.cwd();
const configPath = resolve("tools/build/legalPages/eleventy.config.ts");
const folders: string[] = [];

let output: string;
let page: string;

beforeAll(async () => {
  output = await build();
  page = await readFile(join(output, "legal/privacy-policy/v2.html"), "utf8");
});

afterAll(async () => {
  await Promise.all(folders.map((folder) => rm(folder, { recursive: true })));
});

/** Builds a copy of the legal documents, with these texts in place of their own. */
async function build(texts: Record<string, string> = {}): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "legal-pages-"));
  folders.push(root);
  await cp(join(projectFolder, "legal"), join(root, "legal"), { recursive: true });
  await mkdir(join(root, "in"));
  await Promise.all(Object.entries(texts).map(([file, text]) => writeFile(join(root, file), text)));

  process.chdir(root);
  try {
    await new Eleventy("in", "out", { configPath, quietMode: true }).write();
  } finally {
    process.chdir(projectFolder);
  }

  return join(root, "out");
}

describe("the legal pages build", () => {
  // Cloudflare serves `name.html` at `/legal/name` with no redirect.
  it("writes the listed pages and nothing else", async () => {
    const entries = await readdir(output, { recursive: true, withFileTypes: true });
    const files = entries
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(output.length + 1));

    expect(files.toSorted()).toEqual(
      legalPages()
        .map(({ file }) => file)
        .toSorted(),
    );
  });

  it("is a complete English (Australia) HTML document", () => {
    expect(page.startsWith("<!doctype html>")).toBe(true);
    expect(page).toContain('<html lang="en-AU">');
    expect(page).toContain('<meta charset="utf-8">');
    expect(page).toContain('name="viewport"');
  });

  // People accept the text, so each page holds exactly what the Markdown renderer makes of it.
  it.each(legalPages())("gives $file its own title, text and place in the list", async (listed) => {
    const { id, version, file } = listed;
    const html = await readFile(join(output, file), "utf8");
    const markdown = await readFile(legalDocumentPath(id, version), "utf8");

    expect(html).toContain(`<title>${legalPageTitle(id, version)}</title>`);
    // These only say where a line may break.
    const text = html.replaceAll("<wbr>", "").replaceAll(/<span class="date">(.*?)<\/span>/g, "$1");
    expect(text).toContain(`<main>\n${marked.parse(markdown, { async: false })}</main>`);
    for (const { label, href } of legalVersionList(id, version)) {
      expect(text).toContain(
        href === null ? `<li>${label}</li>` : `<li><a href="${href}">${label}</a></li>`,
      );
    }
  });

  it("keeps the effective date whole, in the text and in the list of versions", () => {
    const date = '<span class="date">\\d{4}-\\d\\d-\\d\\d</span>';

    expect(page).toMatch(new RegExp(`Version 2 · Effective ${date}`));
    expect(page).toMatch(new RegExp(`<li>[^\\n]*Version 2, effective ${date}`));
    expect(page).toMatch(/\.date \{\s*display: inline-block;\s*\}/);
  });

  it("keeps text that looks like front matter or template code", async () => {
    const markdown = "---\nWords: {{ here }}\n---\n\n# Title\n\n{% raw %}\n";
    const folder = await build({ "legal/privacy-policy/v1.md": markdown });

    expect(await readFile(join(folder, "legal/privacy-policy/v1.html"), "utf8")).toContain(
      `<main>\n${marked.parse(markdown, { async: false })}</main>`,
    );
  });

  it("fails for a version with an empty file", async () => {
    await expect(build({ "legal/privacy-policy/v1.md": "\n" })).rejects.toMatchObject({
      originalError: { message: "legal/privacy-policy/v1.md is empty" },
    });
  });

  // The serif belongs to the story and the brand, and a legal page shows neither.
  it("sets no serif font", () => {
    const fonts = page.match(/font(-family)?:[^;}]+/g) ?? [];

    expect(fonts.length).toBeGreaterThan(0);
    for (const font of fonts) {
      expect(font).toMatch(/sans-serif$|-apple-system-(body|title1|title2|headline)$/);
    }
  });

  // Pins the way out of the installed web app's window, and that no other window shows it: a tab has
  // its own, and a store app's reader would open the website inside the app.
  it("links back to the app, shown only in the installed web app", () => {
    expect(page).toContain(
      '<header class="installed-only"><a href="/">Back to And then</a></header>',
    );
    expect(page).toMatch(/\.installed-only \{\s*display: none;\s*\}/);
    expect(page).toMatch(
      /@media \(display-mode: standalone\) \{\s*\.installed-only \{\s*display: block;/,
    );
  });

  // Links in the text may leave the site. Nothing is loaded from elsewhere.
  it("loads nothing from outside", () => {
    expect(page).not.toMatch(
      /<script|<link[^>]*href="(https?:)?\/\/|src="(https?:)?\/\/|url\(|@import/,
    );
  });
});
