import { describe, expect, it } from "vitest";

import { LEGAL_DOCUMENTS } from "./legalDocuments";
import { legalPages, renderLegalPage } from "./legalPages";

describe("legalPages", () => {
  const pages = legalPages();
  const files = pages.map((page) => page.file);

  // Pins one file per version plus one current page per document: 17 versions and 3 current pages.
  it("lists every version and one current page per document", () => {
    expect(files).toHaveLength(20);
    expect(files).toEqual(
      expect.arrayContaining([
        "legal/terms-of-service/v1.html",
        "legal/terms-of-service/v2.html",
        "legal/terms-of-service/v3.html",
        "legal/terms-of-service/v4.html",
        "legal/terms-of-service.html",
        "legal/privacy-policy/v1.html",
        "legal/privacy-policy/v2.html",
        "legal/privacy-policy/v3.html",
        "legal/privacy-policy/v4.html",
        "legal/privacy-policy/v5.html",
        "legal/privacy-policy/v6.html",
        "legal/privacy-policy/v7.html",
        "legal/privacy-policy/v8.html",
        "legal/privacy-policy/v9.html",
        "legal/privacy-policy/v10.html",
        "legal/privacy-policy/v11.html",
        "legal/privacy-policy/v12.html",
        "legal/privacy-policy.html",
        "legal/copyright-terms/equal-shares/v1.html",
        "legal/copyright-terms/equal-shares.html",
      ]),
    );
  });

  it("has no duplicate files", () => {
    expect(new Set(files).size).toBe(files.length);
  });

  it("builds the current page from the newest version", () => {
    expect(pages.find((page) => page.file === "legal/privacy-policy.html")).toEqual({
      id: "privacy-policy",
      version: 12,
      file: "legal/privacy-policy.html",
    });
  });
});

describe("renderLegalPage", () => {
  const page = renderLegalPage("privacy-policy", 2, "# Privacy policy\n\nVersion 2");

  it("is a complete English (Australia) HTML document", () => {
    expect(page.startsWith("<!doctype html>")).toBe(true);
    expect(page).toContain('<html lang="en-AU">');
    expect(page).toContain('<meta charset="utf-8">');
    expect(page).toContain('name="viewport"');
  });

  it("titles the page with the document title and the version", () => {
    expect(page).toContain("<title>Privacy policy, version 2</title>");
  });

  it("renders the Markdown", () => {
    expect(page).toContain("<h1>Privacy policy</h1>");
  });

  // The serif belongs to the story and the brand, and a legal page shows neither.
  it("sets every heading in the page's own sans-serif", () => {
    const fonts = page.match(/font(-family)?:[^;}]+/g);

    expect(fonts).toHaveLength(1);
    expect(fonts?.[0]).toMatch(/,sans-serif$/);
  });

  // Pins that the page shown is plain text and every other version links to its own address.
  it("lists every version, linking all but the one shown", () => {
    expect(page).toContain(
      '<li><a href="/legal/privacy-policy/v1">Version 1, effective 2026-11-09</a></li>',
    );
    expect(page).toContain("<li>Version 2, effective 2026-11-17 (this page)</li>");
    expect(page).toContain(
      '<li><a href="/legal/privacy-policy/v3">Version 3, effective 2026-11-18</a></li>',
    );
    expect(page).toContain(
      '<li><a href="/legal/privacy-policy/v4">Version 4, effective 2026-11-18</a></li>',
    );
    expect(page).toContain(
      '<li><a href="/legal/privacy-policy/v5">Version 5, effective 2026-12-15</a></li>',
    );
    expect(page).toContain(
      '<li><a href="/legal/privacy-policy/v6">Version 6, effective 2026-12-15</a></li>',
    );
    expect(page).toContain(
      '<li><a href="/legal/privacy-policy/v7">Version 7, effective 2026-12-15</a></li>',
    );
    expect(page).toContain(
      '<li><a href="/legal/privacy-policy/v8">Version 8, effective 2026-12-15</a></li>',
    );
    expect(page).toContain(
      '<li><a href="/legal/privacy-policy/v9">Version 9, effective 2026-12-15</a></li>',
    );
    expect(page).toContain(
      '<li><a href="/legal/privacy-policy/v10">Version 10, effective 2026-12-25</a></li>',
    );
    expect(page).toContain(
      '<li><a href="/legal/privacy-policy/v11">Version 11, effective 2026-12-25</a></li>',
    );
    expect(page).toContain(
      '<li><a href="/legal/privacy-policy/v12">Version 12 (current), effective 2026-12-26</a></li>',
    );
  });

  it("marks the current version when it is the page shown", () => {
    expect(renderLegalPage("privacy-policy", 12, "# x")).toContain(
      "<li>Version 12 (current), effective 2026-12-26 (this page)</li>",
    );
  });

  // Pins the way out of the installed web app's window, and that no other window shows it: a tab has
  // its own, and a store app's reader would open the website inside the app.
  it("links back to the app, shown only in the installed web app", () => {
    expect(page).toContain('<nav><a href="/">Back to And then</a></nav>');
    expect(page).toContain("}nav{display:none}");
    expect(page).toContain("@media (display-mode:standalone){nav{display:block}}");
  });

  it("loads nothing from outside", () => {
    expect(page).not.toContain("http://");
    expect(page).not.toContain("https://");
    expect(page).not.toContain("<script");
  });

  // Titles come from the registry, but escaping stops a title with markup from breaking the page.
  it("escapes the title", () => {
    const document = LEGAL_DOCUMENTS["terms-of-service"];
    const original = document.title;
    Object.defineProperty(document, "title", { value: `A & <b> "q"`, configurable: true });

    try {
      expect(renderLegalPage("terms-of-service", 1, "x")).toContain(
        "<title>A &amp; &lt;b&gt; &quot;q&quot;, version 1</title>",
      );
    } finally {
      Object.defineProperty(document, "title", { value: original, configurable: true });
    }
  });
});
