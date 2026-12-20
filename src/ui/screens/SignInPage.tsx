import { useAuth } from "@clerk/expo";
import { useRouter } from "expo-router";
import { useEffect, type ReactNode } from "react";
import { Spinner, YStack } from "tamagui";

import { addDeviceUserToAccount } from "../../client/services/account";
import { SimplePage } from "../shell/SimplePage";

/**
 * `/sign-in`: holds the sign-in `form`, and once a session exists brings this device's stories
 * into the account, then opens the home page.
 */
export function SignInPage({ form }: { form: ReactNode }) {
  const router = useRouter();
  const { isLoaded, isSignedIn } = useAuth();

  useEffect(() => {
    if (!isLoaded || !isSignedIn) {
      return;
    }

    void (async () => {
      await addDeviceUserToAccount();
      router.dismissTo("/");
    })();
  }, [isLoaded, isSignedIn, router]);

  return (
    <SimplePage>
      {isSignedIn === true ? (
        <YStack role="status" aria-label="Signing you in" items="flex-start">
          <Spinner color="primary" aria-label="Signing you in" />
        </YStack>
      ) : (
        form
      )}
    </SimplePage>
  );
}
