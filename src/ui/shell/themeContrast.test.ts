import { describe, expect, it } from "vitest";

import { brandSeed, tamaguiConfig } from "../../../tamagui.config";
import { contrastRatio } from "../../shared/contrast";

const AA_TEXT = 4.5;

type ThemeName = keyof typeof tamaguiConfig.themes;

function themeColours(name: ThemeName) {
  const theme = tamaguiConfig.themes[name];

  return {
    background: theme.background.val,
    color: theme.color.val,
    primary: theme.primary.val,
    placeholder: theme["placeholder-color"].val,
    draft: theme.draft.val,
    error: theme.error.val,
  };
}

describe("theme contrast", () => {
  it.each(["light", "dark"] as const)(
    "the %s brand seed reaches AA as text on the page",
    (scheme) => {
      const { background } = themeColours(scheme);

      expect(contrastRatio(brandSeed[scheme].fill, background)).toBeGreaterThanOrEqual(AA_TEXT);
    },
  );

  it.each(["light", "dark"] as const)(
    "the %s brand seed fill reaches AA under its label",
    (scheme) => {
      expect(contrastRatio(brandSeed[scheme].label, brandSeed[scheme].fill)).toBeGreaterThanOrEqual(
        AA_TEXT,
      );
    },
  );

  it("brand 600 as a single seed would fail as text on the dark page", () => {
    expect(contrastRatio(brandSeed.light.fill, themeColours("dark").background)).toBeLessThan(
      AA_TEXT,
    );
  });

  it("white as a label on the dark seed fill would fail", () => {
    expect(contrastRatio("#ffffff", brandSeed.dark.fill)).toBeLessThan(AA_TEXT);
  });

  it.each([
    "light",
    "dark",
    "light_level2",
    "dark_level2",
    "light_brand",
    "dark_brand",
    "light_destructive",
    "dark_destructive",
  ] as const)("%s text reaches AA on its background", (name) => {
    const { background, color } = themeColours(name);

    expect(contrastRatio(color, background)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  // A draft in nearly the story's colour looks as if it were already in the story.
  it.each(["light", "dark"] as const)(
    "a %s draft reads on the page and apart from the story",
    (scheme) => {
      const { background, color, draft } = themeColours(scheme);

      expect(contrastRatio(draft, background)).toBeGreaterThanOrEqual(AA_TEXT);
      expect(contrastRatio(draft, color)).toBeGreaterThanOrEqual(1.5);
    },
  );

  it.each(["light", "dark"] as const)("the %s placeholder reaches AA on the page", (scheme) => {
    const { background, placeholder } = themeColours(scheme);

    expect(contrastRatio(placeholder, background)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each(["light", "dark", "light_level2", "dark_level2"] as const)(
    "%s error text reaches AA on its background",
    (name) => {
      const { background, error } = themeColours(name);

      expect(contrastRatio(error, background)).toBeGreaterThanOrEqual(AA_TEXT);
    },
  );

  it.each(["light", "dark", "light_level2", "dark_level2"] as const)(
    "%s primary reaches AA on its background",
    (name) => {
      const { background, primary } = themeColours(name);

      expect(contrastRatio(primary, background)).toBeGreaterThanOrEqual(AA_TEXT);
    },
  );
});
