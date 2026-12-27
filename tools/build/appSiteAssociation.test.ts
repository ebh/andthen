import { readdirSync, readFileSync } from "node:fs";
import { parse } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const associationSchema = z.object({
  applinks: z.object({
    details: z.tuple([
      z.object({
        appIDs: z.array(z.string()),
        components: z.array(z.object({ "/": z.string(), exclude: z.boolean().optional() })),
      }),
    ]),
  }),
});

const association = associationSchema.parse(
  JSON.parse(readFileSync("public/.well-known/apple-app-site-association", "utf8")),
);
const { appIDs, components } = association.applinks.details[0];

/** Apple's matching: `?` is one character, `*` is any run of characters. The first match decides. */
function opensApp(path: string): boolean {
  const match = components.find(({ "/": pattern }) => {
    const regex = pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\?/g, ".")
      .replace(/\*/g, ".*");
    return new RegExp(`^${regex}$`).test(path);
  });

  return match !== undefined && match.exclude !== true;
}

/** What the site serves at its top level: `public/`, the app's routes and the build's own output. `/legal` is no entry: it is a valid story ID, and only `/legal/*` is a page. */
function topLevelNames(): string[] {
  const routes = readdirSync("src/app")
    .map((file) => parse(file).name)
    .filter((name) => name !== "index");

  return [...readdirSync("public"), ...routes, "_expo", "sw.js"];
}

describe("apple-app-site-association", () => {
  it("names the app by its Team ID and bundle ID", () => {
    expect(appIDs).toEqual(["TVSP9Q7BNG.page.andthen.app"]);
  });

  it("opens the app for a story link", () => {
    expect(opensApp("/abc12")).toBe(true);
    expect(opensApp("/legal")).toBe(true);
    expect(opensApp("/AB9z0")).toBe(true);
    expect(opensApp("/docs1")).toBe(true);
  });

  it("leaves every other address to the browser", () => {
    expect(opensApp("/")).toBe(false);
    expect(opensApp("/abc123")).toBe(false);
    expect(opensApp("/legal/privacy-policy")).toBe(false);
    expect(opensApp("/docs")).toBe(false);
    // Five characters after the slash, as a story ID has.
    expect(opensApp("/docs/")).toBe(false);
    expect(opensApp("/docs/a-help-doc")).toBe(false);
    expect(opensApp("/sign-in")).toBe(false);
    expect(opensApp("/api/x")).toBe(false);
  });

  // The help docs are built into `dist/docs`, so anything else of that name would share the address.
  it("leaves /docs to the help docs", () => {
    expect(topLevelNames()).not.toContain("docs");
  });

  it("excludes every top-level file or folder the site serves whose five-character name looks like a story ID", () => {
    const served = topLevelNames().filter((name) => name.length === 5);

    expect(served.length).toBeGreaterThan(0);
    expect(served.filter((name) => opensApp(`/${name}`))).toEqual([]);
  });
});
