import { SignIn as ClerkSignIn } from "@clerk/expo/web";
import { useTheme } from "tamagui";

import { SignInPage } from "./SignInPage";

/**
 * `/sign-in` on the web: Clerk's own sign-in and sign-up form. `SignIn.native.tsx` beside this
 * file takes over in the store apps.
 */
export function SignIn() {
  const appearance = useClerkAppearance();

  return (
    <SignInPage
      form={
        <ClerkSignIn
          routing="hash"
          withSignUp
          fallbackRedirectUrl="/sign-in"
          signUpFallbackRedirectUrl="/sign-in"
          appearance={appearance}
        />
      }
    />
  );
}

// Clerk draws its form with its own CSS, so it takes colour values rather than our theme keys.
// Each is the value of a theme role, so light and dark follow the app. `colorBorder` is the text
// colour, not our border role, because Clerk draws its borders at a fixed 11% opacity of it.
function useClerkAppearance() {
  const theme = useTheme();

  return {
    variables: {
      colorBackground: theme.background.val,
      colorForeground: theme.color.val,
      colorMutedForeground: theme.muted.val,
      colorNeutral: theme.color.val,
      colorPrimary: theme.primary.val,
      colorPrimaryForeground: theme.background.val,
      colorDanger: theme.error.val,
      colorBorder: theme.color.val,
      colorInput: theme.background.val,
      colorInputForeground: theme.color.val,
      fontFamily: "Inter_400Regular, system-ui, sans-serif",
    },
  };
}
