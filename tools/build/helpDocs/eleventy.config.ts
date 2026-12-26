import { basename, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { IdAttributePlugin, type UserConfig } from "@11ty/eleventy";
import { marked, Renderer, type Tokens } from "marked";
import { z } from "zod";

// An address is permanent, so a file name has to be one we are happy to keep. `index` would take
// `/docs/`, and a folder would add a level to the address.
const FILE_NAME = /^(?!index\.md$)[a-z0-9]+(-[a-z0-9]+)*\.md$/;

// A wide table scrolls inside its own box. Safari lets the keyboard reach the box only with a
// `tabindex`.
class HelpDocRenderer extends Renderer {
  override table(token: Tokens.Table): string {
    return `<div class="table" role="region" aria-label="Table" tabindex="0">\n${super.table(token)}</div>\n`;
  }
}

function permalink(data: unknown): string {
  const { page } = z.object({ page: z.object({ inputPath: z.string() }) }).parse(data);

  // Eleventy's own `fileSlug` and `filePathStem` drop a date from the name.
  return `docs/${basename(page.inputPath, ".md")}.html`;
}

function renderBody(markdown: string): string {
  const html = marked.parse(markdown, { async: false, renderer: new HelpDocRenderer() });
  if (/<h1[\s>]/i.test(html)) {
    throw new Error("Remove the `#` heading: the front matter `title` is already the page's `h1`.");
  }

  return html;
}

/**
 * Builds each `<name>.md` in the input folder into `docs/<name>.html` in the output folder.
 * Cloudflare serves that at `/docs/<name>` with no redirect.
 */
export default function eleventyConfig(config: UserConfig) {
  const nameInInput = (inputPath: string) => relative(config.directories.input, inputPath);
  // Strict, so a mistyped key fails. The keys after `page` are ones Eleventy sets itself.
  const helpDocSchema = z.strictObject({
    title: z
      .string({ error: "Front matter needs a `title` that is text. Quote a number or a date." })
      .trim()
      .min(1, "`title` is empty."),
    page: z.object({
      inputPath: z
        .string()
        .refine(
          (inputPath) => FILE_NAME.test(nameInInput(inputPath)),
          "Name the file with lowercase words joined by hyphens, not in a folder and not `index`.",
        ),
    }),
    layout: z.literal("helpDoc.njk", "A doc can't choose its own `layout`."),
    collections: z.unknown(),
    eleventy: z.unknown(),
    eleventyDataSchema: z.unknown(),
    permalink: z.custom((value) => value === permalink, "A doc can't choose its own `permalink`."),
    pkg: z.unknown(),
  });

  // The layouts sit outside the input folder, so that it holds only docs. Eleventy takes their
  // folder relative to the input folder.
  const layouts = fileURLToPath(new URL("../layouts", import.meta.url));
  config.setIncludesDirectory(relative(config.directories.input, layouts));

  config.addPlugin(IdAttributePlugin, {
    // An apostrophe vanishes, so "It’s" gives `its` and not `it-s`.
    slugify: (text: string) => config.getFilter("slugify")(text.replace(/['‘’]/g, "")),
  });
  config.setLibrary("md", { render: renderBody });

  config.addGlobalData("layout", "helpDoc.njk");
  config.addGlobalData("eleventyDataSchema", () => (data: unknown) => {
    helpDocSchema.parse(data);
  });
  config.addGlobalData("permalink", () => permalink);

  return {
    templateFormats: ["md"],
    // `{{ }}` and `{% %}` in a doc are text, not template code.
    markdownTemplateEngine: false,
  };
}
