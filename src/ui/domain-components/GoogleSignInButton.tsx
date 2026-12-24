import { Image, useColorScheme, useWindowDimensions } from "react-native";
import { Button } from "tamagui";

import { providerButtonColours } from "../../client/logic/providerButtonColours";
import { themeNameFor } from "../../client/logic/themeName";
import { secondaryButton } from "../shell/buttonStyles";
import googleLogoDark from "./google-logo-dark.png";
import googleLogoLight from "./google-logo-light.png";

export interface ProviderButtonProps {
  disabled: boolean;
  busy: boolean;
  onPress: () => void;
}

/** Google's rules fix the logo, the colours and the words, so the button keeps them while it works. */
export function GoogleSignInButton({ disabled, busy, onPress }: ProviderButtonProps) {
  const themeName = themeNameFor(useColorScheme());
  const { fill, text, border } = providerButtonColours[themeName].google;
  // The logo grows with the label, which follows the phone's text size.
  const { fontScale } = useWindowDimensions();
  const logoSize = 20 * fontScale;

  return (
    <Button
      {...secondaryButton}
      bg={`${fill} hover:${fill} press:${fill} focus:${fill}`}
      color={text}
      borderColor={border}
      icon={
        <Image
          source={themeName === "dark" ? googleLogoDark : googleLogoLight}
          style={{ width: logoSize, height: logoSize }}
          accessible={false}
        />
      }
      disabled={disabled}
      // A store app's button does not tell a screen reader it is disabled without this.
      accessible
      aria-busy={busy}
      {...(busy && { opacity: 1 })}
      onPress={onPress}
    >
      Continue with Google
    </Button>
  );
}
