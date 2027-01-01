import { Platform } from "react-native";

export const wordmarkStyle = {
  fontFamily: "story",
  fontSize: "xl",
  lineHeight: "xl",
  fontWeight: "600",
} as const;

export const pageTitleStyle = {
  fontFamily: "body",
  fontSize: "3xl",
  lineHeight: "3xl",
  fontWeight: "600",
} as const;

export const sectionTitleStyle = {
  fontFamily: "body",
  fontSize: "2xl",
  lineHeight: "2xl",
  fontWeight: "600",
} as const;

/** Any larger and iOS breaks a word of the headline in two. */
export const HEADLINE_MAX_SCALE = 2;

// iOS cuts the tops off letters this large on a line no taller than the text.
export function landingHeadlineStyle(phone: boolean) {
  return {
    fontFamily: "story",
    ...(phone
      ? ({ fontSize: "4xl", lineHeight: "4xl" } as const)
      : ({ fontSize: "6xl", lineHeight: "66px" } as const)),
    fontWeight: "600",
    maxFontSizeMultiplier: HEADLINE_MAX_SCALE,
  } as const;
}

/** Text a person reads in full on a form page, a step up from a control's own size. */
export const bodyTextStyle = { fontSize: "base", lineHeight: "base" } as const;

/** A link that stands by itself. In a store app a link otherwise looks like the text around it. */
export const linkStyle = {
  ...bodyTextStyle,
  color: "primary",
  textDecorationLine: "underline",
} as const;

export const noteStyle = { fontSize: 15, lineHeight: "22px" } as const;

export const smallNoteStyle = { fontSize: 14, lineHeight: "20px" } as const;

// Spread onto text that must keep its size. A browser has no such setting and rejects the prop.
export const fixedTextSize = Platform.OS === "web" ? {} : { allowFontScaling: false };
