import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Eleventy } from "@11ty/eleventy";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { contrastRatio } from "../../../src/shared/contrast.ts";

const folders: string[] = [];
const projectFolder = process.cwd();
const configPath = resolve("tools/build/helpDocs/eleventy.config.ts");

afterAll(async () => {
  process.chdir(projectFolder);
  await Promise.all(folders.map((folder) => rm(folder, { recursive: true })));
});

/**
 * Builds these files as the help docs, and returns the output folder. It builds from inside the
 * temporary folder, because Eleventy takes seconds to search an input outside the working folder.
 */
async function build(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "help-docs-"));
  folders.push(root);
  const input = join(root, "in");
  const output = join(root, "out");
  await mkdir(input);
  await mkdir(output);

  await Promise.all(
    Object.entries(files).map(async ([file, text]) => {
      await mkdir(dirname(join(input, file)), { recursive: true });
      await writeFile(join(input, file), text);
    }),
  );
  process.chdir(root);
  await new Eleventy("in", "out", { configPath, quietMode: true }).write();

  return output;
}

function doc(body = "Words.", frontMatter = "title: A title"): string {
  return `---\n${frontMatter}\n---\n\n${body}\n`;
}

describe("the help docs build", () => {
  let output: string;
  let page: string;

  beforeAll(async () => {
    output = await build({
      "first-doc.md": doc(
        [
          "## Leave a story",
          "## Leave a story",
          "## It’s Ada's turn, you’ve seen",
          "Type {{ name }} and {% raw %}.",
          "[The other](second-doc#words)",
          "| Action | Who |\n| --- | --- |\n| Skip | Anyone |",
        ].join("\n\n"),
        'title: "Fish & <chips>"',
      ),
      "2027-01-05-dated-doc.md": doc(),
      "second-doc.md": doc(),
    });
    page = await readFile(join(output, "docs/first-doc.html"), "utf8");
  });

  // Cloudflare serves `name.html` at `/docs/name` with no redirect.
  it("writes one page per doc, under docs/ only", async () => {
    expect(await readdir(output)).toEqual(["docs"]);
    expect((await readdir(join(output, "docs"))).toSorted()).toEqual([
      "2027-01-05-dated-doc.html",
      "first-doc.html",
      "second-doc.html",
    ]);
  });

  it("builds with no docs at all", async () => {
    expect(await readdir(await build({}))).toEqual([]);
  });

  it("shows the title as text, in the tab and as the heading", () => {
    expect(page).toContain("<title>Fish &amp; &lt;chips&gt;</title>");
    expect(page).toMatch(/<h1 id="[^"]+">Fish &amp; &lt;chips&gt;<\/h1>/);
  });

  it("gives a repeated heading a different id", () => {
    expect(page).toContain('<h2 id="leave-a-story">');
    expect(page).toContain('<h2 id="leave-a-story-2">');
  });

  it("drops apostrophes from a heading's id", () => {
    expect(page).toContain('<h2 id="its-adas-turn-youve-seen">');
  });

  it("puts a table in a box that the keyboard can reach and scroll", () => {
    expect(page).toMatch(
      /<div class="table" role="region" aria-label="Table" tabindex="0">\s*<table>[^]*<\/table>\s*<\/div>/,
    );
  });

  it("leaves template syntax in a doc as text", () => {
    expect(page).toContain("Type {{ name }} and {% raw %}.");
  });

  // A legal page links here, and a store app opens both in a browser over itself. A link to the home
  // page would show its reader the website, where they may be a stranger with none of their choices.
  it("links back to the app, shown only in the installed web app", () => {
    expect(page).toContain(
      '<header class="installed-only"><a href="/">Back to And then</a></header>',
    );
    expect(page).toMatch(/\.installed-only \{\s*display: none;\s*\}/);
  });

  it("is in Australian English, asks nothing of another origin and says how to get support", () => {
    expect(page).toContain('<html lang="en-AU">');
    expect(page).toContain('href="mailto:support@andthen.page"');
    expect(page).not.toMatch(/<script|(src|href)="(https?:)?\/\/|url\(|@import/);
  });

  it("never splits the app's name across two lines", async () => {
    const folder = await build({
      "a-doc.md": doc("Open And then.", "title: Get help with And then"),
    });

    const html = await readFile(join(folder, "docs/a-doc.html"), "utf8");

    expect(html).toContain('<h1 id="get-help-with-and-then">Get help with And&nbsp;then</h1>');
    expect(html).toContain("<p>Open And&nbsp;then.</p>");
  });

  it("lets the support address break after the @", () => {
    expect(page).toContain(">support@<wbr>andthen.page</a>");
  });

  it("gives the support address once, in the text or below it", async () => {
    const folder = await build({
      "a-doc.md": doc("Email [support@andthen.page](mailto:support@andthen.page)."),
    });
    const html = await readFile(join(folder, "docs/a-doc.html"), "utf8");

    expect(html.match(/mailto:/g)).toHaveLength(1);
    expect(html).not.toContain("<footer>");
    expect(html).toContain('<a href="mailto:support@andthen.page">support@<wbr>andthen.page</a>');
  });

  it.each(["light", "dark"])("keeps text and links at WCAG AA in the %s scheme", (scheme) => {
    const palettes = [...page.matchAll(/:root\s*\{([^}]*)\}/g)].map(
      ([, rules = ""]) =>
        new Map(
          rules.split(";").map((rule): [string, string] => {
            const [name = "", value = ""] = rule.split(":").map((part) => part.trim());
            return [name, value];
          }),
        ),
    );
    const palette = palettes[scheme === "light" ? 0 : 1];

    for (const text of ["--text", "--link"]) {
      for (const behind of ["--page", "--code"]) {
        const ratio = contrastRatio(palette?.get(text) ?? "", palette?.get(behind) ?? "");

        expect(ratio, `${text} on ${behind}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each([
    ["no title", "a-doc.md", "author: nobody"],
    ["a title that is a number", "a-doc.md", "title: 2024"],
    // Either could move a page out of `/docs`, over one of the app's own files.
    ["a permalink of its own", "a-doc.md", "title: T\npermalink: index.html"],
    ["a computed permalink", "a-doc.md", "title: T\neleventyComputed:\n  permalink: index.html"],
    ["an empty title", "a-doc.md", 'title: " "'],
    ["a capital in its name", "A-doc.md", "title: T"],
    ["an underscore in its name", "a_doc.md", "title: T"],
    ["the name index", "index.md", "title: T"],
    ["a folder", "a/doc.md", "title: T"],
    ["a mistyped front matter key", "a-doc.md", "title: T\ntitel: T"],
    ["a layout of its own", "a-doc.md", "title: T\nlayout: false"],
  ])("fails, naming the file, for a doc with %s", async (_, file, frontMatter) => {
    await expect(build({ [file]: doc("Words.", frontMatter) })).rejects.toThrow(file);
  });

  it.each(["# Another title", "Another title\n===", "<h1>Another title</h1>"])(
    "fails for a doc with a top-level heading of its own: %j",
    async (heading) => {
      await expect(build({ "a-doc.md": doc(heading) })).rejects.toThrow("a-doc.md");
    },
  );
});
