import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { UserConfig } from "@11ty/eleventy";
import { marked } from "marked";

import { legalDocumentPath } from "../../../src/shared/legalDocuments.ts";
import { legalPages, legalPageTitle, legalVersionList } from "../../../src/shared/legalPages.ts";

/**
 * Builds a page into the output folder for every file that `legalPages()` lists. The registry, not
 * the input folder, says which pages there are, so the input folder holds no templates.
 */
export default function eleventyConfig(config: UserConfig) {
  // Eleventy takes the layouts' folder relative to the input folder.
  const layouts = fileURLToPath(new URL("../layouts", import.meta.url));
  config.setIncludesDirectory(relative(config.directories.input, layouts));
  // Markdown is trusted repo content, so there is no sanitiser.
  config.setLibrary("md", { render: (markdown) => marked.parse(markdown, { async: false }) });

  for (const { id, version, file } of legalPages()) {
    const path = legalDocumentPath(id, version);
    const markdown = readFileSync(path, "utf8");
    if (markdown.trim() === "") {
      throw new Error(`${path} is empty`);
    }

    // Eleventy reads a `---` block at the very start as front matter, and would drop it from the page.
    config.addTemplate(file.replace(/\.html$/, ".md"), `\n${markdown}`, {
      layout: "legalPage.njk",
      permalink: file,
      title: legalPageTitle(id, version),
      versions: legalVersionList(id, version),
    });
  }

  return {
    templateFormats: ["md"],
    // `{{ }}` and `{% %}` in the text are text, not template code.
    markdownTemplateEngine: false,
  };
}
