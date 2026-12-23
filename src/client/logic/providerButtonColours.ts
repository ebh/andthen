/**
 * Fixed by each company's button rules, so they are not our theme's colours:
 * https://developer.apple.com/design/human-interface-guidelines/sign-in-with-apple
 * https://developers.google.com/identity/branding-guidelines
 */
export const providerButtonColours = {
  light: {
    apple: { fill: "#000000", text: "#ffffff", border: "#000000" },
    google: { fill: "#ffffff", text: "#1f1f1f", border: "#747775" },
  },
  dark: {
    apple: { fill: "#ffffff", text: "#000000", border: "#ffffff" },
    google: { fill: "#131314", text: "#e3e3e3", border: "#8e918f" },
  },
} as const;
