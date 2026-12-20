import { YStack } from "tamagui";

import { EmailSignIn } from "../domain-components/EmailSignIn";
import { GoogleSignInButton } from "../domain-components/GoogleSignInButton";
import { SignInPage } from "./SignInPage";

/**
 * The store apps' `/sign-in`: Clerk's prebuilt form is web-only, so it holds our own. The
 * provider buttons sit above the email form.
 */
export function SignIn() {
  return (
    <SignInPage
      form={
        <YStack gap="3" w="100%">
          <GoogleSignInButton />
          <EmailSignIn />
        </YStack>
      }
    />
  );
}
