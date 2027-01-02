import { describe, expect, it } from "vitest";

import { legalPages, legalPageTitle, legalVersionList } from "./legalPages";

describe("legalPages", () => {
  const pages = legalPages();
  const files = pages.map((page) => page.file);

  // Pins one file per version plus one current page per document: 21 versions and 3 current pages.
  it("lists every version and one current page per document", () => {
    expect(files).toHaveLength(25);
    expect(files).toEqual(
      expect.arrayContaining([
        "legal/terms-of-service/v1.html",
        "legal/terms-of-service/v2.html",
        "legal/terms-of-service/v3.html",
        "legal/terms-of-service/v4.html",
        "legal/terms-of-service/v5.html",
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
        "legal/privacy-policy/v13.html",
        "legal/privacy-policy/v14.html",
        "legal/privacy-policy/v15.html",
        "legal/privacy-policy/v16.html",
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
      version: 16,
      file: "legal/privacy-policy.html",
    });
  });
});

describe("legalPageTitle", () => {
  it("names the document and the version", () => {
    expect(legalPageTitle("privacy-policy", 2)).toBe("Privacy policy, version 2");
  });
});

describe("legalVersionList", () => {
  // Pins that the page shown has no link and every other version links to its own address.
  it("lists every version, linking all but the one shown", () => {
    expect(legalVersionList("privacy-policy", 2)).toEqual([
      { label: "Version 1, effective 2026-11-09", href: "/legal/privacy-policy/v1" },
      { label: "Version 2, effective 2026-11-17 (this page)", href: null },
      { label: "Version 3, effective 2026-11-18", href: "/legal/privacy-policy/v3" },
      { label: "Version 4, effective 2026-11-18", href: "/legal/privacy-policy/v4" },
      { label: "Version 5, effective 2026-12-15", href: "/legal/privacy-policy/v5" },
      { label: "Version 6, effective 2026-12-15", href: "/legal/privacy-policy/v6" },
      { label: "Version 7, effective 2026-12-15", href: "/legal/privacy-policy/v7" },
      { label: "Version 8, effective 2026-12-15", href: "/legal/privacy-policy/v8" },
      { label: "Version 9, effective 2026-12-15", href: "/legal/privacy-policy/v9" },
      { label: "Version 10, effective 2026-12-25", href: "/legal/privacy-policy/v10" },
      { label: "Version 11, effective 2026-12-25", href: "/legal/privacy-policy/v11" },
      { label: "Version 12, effective 2026-12-26", href: "/legal/privacy-policy/v12" },
      { label: "Version 13, effective 2026-12-27", href: "/legal/privacy-policy/v13" },
      { label: "Version 14, effective 2027-01-02", href: "/legal/privacy-policy/v14" },
      { label: "Version 15, effective 2027-01-02", href: "/legal/privacy-policy/v15" },
      {
        label: "Version 16 (current), effective 2027-01-02",
        href: "/legal/privacy-policy/v16",
      },
    ]);
  });

  it("marks the current version when it is the page shown", () => {
    expect(legalVersionList("privacy-policy", 16).at(-1)).toEqual({
      label: "Version 16 (current), effective 2027-01-02 (this page)",
      href: null,
    });
  });
});
