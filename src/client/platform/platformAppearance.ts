import type { Appearance } from "../logic/appearance";

const SCHEMES = ["light", "dark"] as const;

/**
 * Turns what the browser draws, such as scrollbars and focus rings, and the colour of its own bar.
 * `public/index.html` has the bar's colour for each scheme.
 */
export function showAppearance(appearance: Appearance): void {
  document.documentElement.style.colorScheme = appearance === "system" ? "" : appearance;

  for (const scheme of SCHEMES) {
    const colour = document.querySelector(`meta[name="theme-color"][data-scheme="${scheme}"]`);
    colour?.setAttribute("media", mediaFor(scheme, appearance));
  }
}

function mediaFor(scheme: (typeof SCHEMES)[number], appearance: Appearance): string {
  if (appearance === "system") {
    return `(prefers-color-scheme: ${scheme})`;
  }

  return scheme === appearance ? "all" : "not all";
}
