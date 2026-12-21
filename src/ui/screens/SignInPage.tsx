import { useRouter } from "expo-router";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Spinner, YStack } from "tamagui";

import { useAccountSession } from "../../client/hooks/useAccountSession";
import { addDeviceUserToAccount } from "../../client/services/account";
import { createSignInCompletion } from "../../client/services/signInCompletion";
import { SimplePage } from "../shell/SimplePage";

/**
 * `/sign-in`: holds the sign-in `form`, and once a session exists brings this device's stories
 * into the account, then opens the home page.
 */
export function SignInPage({ form }: { form: ReactNode }) {
  const router = useRouter();
  const { session } = useAccountSession();
  const [completion] = useState(() =>
    createSignInCompletion(session, {
      addDeviceUser: addDeviceUserToAccount,
      openHome: () => {
        router.dismissTo("/");
      },
    }),
  );
  const finishing = useSyncExternalStore(completion.subscribe, completion.getSnapshot);

  return (
    <SimplePage>
      {finishing ? (
        <YStack role="status" aria-label="Signing you in" items="flex-start">
          <Spinner color="primary" aria-label="Signing you in" />
        </YStack>
      ) : (
        form
      )}
    </SimplePage>
  );
}
