import { useRouter } from "expo-router";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Paragraph, Spinner, YStack } from "tamagui";

import { useAccountSession } from "../../client/hooks/useAccountSession";
import { addDeviceUserToAccount } from "../../client/services/account";
import { createSignInCompletion } from "../../client/services/signInCompletion";
import { SimplePage } from "../shell/SimplePage";
import { bodyTextStyle } from "../shell/textStyles";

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
  const stage = useSyncExternalStore(completion.subscribe, completion.getSnapshot);

  return (
    <SimplePage>{stage === "form" ? form : <Finishing isSlow={stage === "slow"} />}</SimplePage>
  );
}

function Finishing({ isSlow }: { isSlow: boolean }) {
  return (
    <YStack
      role="status"
      aria-label="Signing you in"
      grow={1}
      gap="4"
      py="16"
      items="center"
      justify="center"
    >
      <Spinner size="large" color="primary" aria-label="Signing you in" />
      <Paragraph {...bodyTextStyle} color="muted">
        Signing you in…
      </Paragraph>
      {isSlow && (
        <Paragraph {...bodyTextStyle} color="muted" text="center" whiteSpace="pre-line">
          {"This is taking longer than usual.\nKeep this page open."}
        </Paragraph>
      )}
    </YStack>
  );
}
