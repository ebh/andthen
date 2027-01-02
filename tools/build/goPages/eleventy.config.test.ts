import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Eleventy } from "@11ty/eleventy";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { IOS_APP_STORE_URL } from "../../../src/client/logic/appStoreLink.ts";

describe("the second host's files", () => {
  let output: string;
  let page: string;

  beforeAll(async () => {
    output = await mkdtemp(join(tmpdir(), "go-pages-"));
    await new Eleventy("go-pages", output, {
      configPath: "tools/build/goPages/eleventy.config.ts",
      quietMode: true,
    }).write();
    page = await readFile(join(output, "open.html"), "utf8");
  });

  afterAll(async () => {
    await rm(output, { recursive: true });
  });

  it("says how to get the app, in the shared layout", () => {
    expect(page).toContain("<title>Open And then</title>");
    expect(page).toContain(`href="${IOS_APP_STORE_URL}"`);
    expect(page).toContain("prefers-color-scheme: dark");
  });

  // The pass is good for five minutes, and a browser's history can be read over a shoulder.
  it("takes the pass out of the address, and loads nothing from elsewhere", () => {
    expect(page).toContain('history.replaceState(null, "", location.pathname)');
    expect(page).not.toMatch(/src="(?!\/)/);
  });

  // Without the JSON type and this address, iOS would never hand the link to the app.
  it("lets the app claim /open and nothing else", async () => {
    const association = z
      .object({ applinks: z.unknown() })
      .parse(
        JSON.parse(await readFile(join(output, ".well-known/apple-app-site-association"), "utf8")),
      );

    expect(association.applinks).toEqual({
      details: [{ appIDs: ["TVSP9Q7BNG.page.andthen.app"], components: [{ "/": "/open" }] }],
    });
    expect(await readFile(join(output, "_headers"), "utf8")).toMatch(
      /^\/\.well-known\/apple-app-site-association\n {2}Content-Type: application\/json$/m,
    );
  });
});
