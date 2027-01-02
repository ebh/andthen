import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { UserConfig } from "@11ty/eleventy";

import { IOS_APP_STORE_URL } from "../../../src/client/logic/appStoreLink.ts";

/**
 * Builds `<name>.njk` in the input folder into `<name>.html`, which Cloudflare serves at `/<name>`, and
 * copies the files the host serves as they are.
 */
export default function eleventyConfig(config: UserConfig) {
  // The layouts sit outside the input folder. Eleventy takes their folder relative to it.
  const layouts = fileURLToPath(new URL("../layouts", import.meta.url));
  config.setIncludesDirectory(relative(config.directories.input, layouts));
  config.addPassthroughCopy({ "go-pages/public": "/", "public/icon.svg": "icon.svg" });

  config.addGlobalData("layout", "page.njk");
  config.addGlobalData("appStoreUrl", IOS_APP_STORE_URL);
  config.addGlobalData("permalink", () => "{{ page.fileSlug }}.html");

  return { templateFormats: ["njk"] };
}
