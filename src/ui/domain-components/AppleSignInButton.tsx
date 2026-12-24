import {
  AppleAuthenticationButton,
  AppleAuthenticationButtonStyle,
  AppleAuthenticationButtonType,
} from "expo-apple-authentication";
import { useColorScheme, View } from "react-native";

import { themeNameFor } from "../../client/logic/themeName";
import { secondaryButton } from "../shell/buttonStyles";
import type { ProviderButtonProps } from "./GoogleSignInButton";

interface AppleSignInButtonProps extends ProviderButtonProps {
  /** The Google button's height, once it has been laid out. Large text makes it wrap and grow. */
  height: number | undefined;
}

/** The opacity a disabled Google button shows beside this one. */
const FADED = 0.35;

/**
 * Apple's own button, which draws its words and logo. It has no disabled state, so while it is
 * disabled the view around it takes its touches and stands in for it to a screen reader.
 */
export function AppleSignInButton({ disabled, busy, height, onPress }: AppleSignInButtonProps) {
  const themeName = themeNameFor(useColorScheme());

  return (
    <View
      accessible={disabled}
      {...(disabled && {
        role: "button",
        "aria-label": "Continue with Apple",
        "aria-disabled": true,
        "aria-busy": busy,
      })}
      style={{ pointerEvents: disabled ? "none" : "auto", opacity: disabled && !busy ? FADED : 1 }}
    >
      <AppleAuthenticationButton
        buttonType={AppleAuthenticationButtonType.CONTINUE}
        buttonStyle={
          themeName === "dark"
            ? AppleAuthenticationButtonStyle.WHITE
            : AppleAuthenticationButtonStyle.BLACK
        }
        cornerRadius={secondaryButton.rounded}
        style={{ width: "100%", height: height ?? secondaryButton.minH }}
        onPress={onPress}
      />
    </View>
  );
}
