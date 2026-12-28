import { isWeb } from "tamagui";

export const BUTTON_CORNER = 10;

/** For a `Button.Text`, which does not take the text props its button is given. */
export const buttonTextStyle = { fontSize: 16, lineHeight: "20px", fontWeight: "600" } as const;

const button = {
  size: "xl",
  h: "auto",
  minH: 48,
  py: 8,
  px: 20,
  rounded: BUTTON_CORNER,
  ...buttonTextStyle,
  // On iOS a button does not pass its own weight on.
  textProps: { fontWeight: "600" },
} as const;

export const primaryButton = {
  ...button,
  borderWidth: 0,
  bg: "primary hover:primary press:primary focus:primary",
  color: "on-primary",
} as const;

export const secondaryButton = { ...button, variant: "outlined", color: "color" } as const;

export const quietButton = { ...button, variant: "quiet", color: "primary" } as const;

export const notReadyButton = {
  ...button,
  borderWidth: 0,
  bg: "soft",
  color: "muted",
  disabled: true,
  opacity: 1,
} as const;

/** Looks not ready and can still be pressed, for an action whose press goes to what is missing. */
export const notYetButton = { ...notReadyButton, disabled: false } as const;

export const textButton = {
  ...button,
  variant: "quiet",
  color: "primary",
  minH: 44,
  px: 0,
  fontSize: 15,
} as const;

export const signButton = {
  size: "xl",
  variant: "quiet",
  w: 44,
  h: 44,
  px: 0,
  py: 0,
  rounded: 22,
  color: "muted",
  shrink: 0,
} as const;

export const keepsFieldFocus = isWeb
  ? {
      onMouseDown: (event: { preventDefault: () => void }) => {
        event.preventDefault();
      },
    }
  : {};

/** For the text of a button that can be docked: it leaves a phone room for what is written above. */
export const DOCKED_BUTTON_TEXT = { maxFontSizeMultiplier: 1.6 } as const;

/**
 * For the answers to one question, in a row that wraps. Side by side on a phone, and equal where
 * both labels fit in half. Labels too long to share a line take a row each. On a tablet or a desk
 * each is as wide as its words.
 */
export function answerButtonLayout(phone: boolean) {
  return {
    ...(phone && ({ flex: 1, flexBasis: 0 } as const)),
    minW: "max-content",
    textProps: { fontWeight: "600", textAlign: "center" },
  } as const;
}
