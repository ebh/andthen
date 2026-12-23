import { useRouter } from "expo-router";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Paragraph, Spinner, XStack, YStack } from "tamagui";

import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useAfterSignIn } from "../../client/hooks/useAfterSignIn";
import { addDeviceUserToAccount } from "../../client/services/account";
import { createSignInCompletion } from "../../client/services/signInCompletion";
import { PageScroll } from "../shell/PageScroll";
import { bodyTextStyle } from "../shell/textStyles";
import { Wordmark } from "../shell/Wordmark";

export const EMAIL_STAYS_PRIVATE = "Other writers see the name you pick, never your email address.";
export const ACCOUNT_IS_OPTIONAL = "An account is optional.";

interface SignInPageProps {
  form: ReactNode;
  /** Sits above the form on a phone and beside it from `md` up. */
  aside?: ReactNode;
}

/**
 * `/sign-in`: holds the sign-in `form`, and once a session exists brings this device's stories
 * into the account, then opens the story the reader came from, or the home page.
 */
export function SignInPage({ form, aside }: SignInPageProps) {
  const router = useRouter();
  const { session } = useAccountSession();
  const { path } = useAfterSignIn();
  const [completion] = useState(() =>
    createSignInCompletion(session, {
      addDeviceUser: addDeviceUserToAccount,
      openNextPage: () => {
        router.dismissTo(path);
      },
    }),
  );
  const stage = useSyncExternalStore(completion.subscribe, completion.getSnapshot);

  return (
    <PageScroll scrollsUnderHeader>
      <XStack bg="background" grow={1} flexDirection="column md:row">
        {stage === "form" && aside}
        <YStack flex="md:1" grow={1} px="5 md:8" pt="5 md:28" pb="10" items="center">
          <YStack maxW="narrow" w="100%" grow={1}>
            {stage === "form" ? (
              form
            ) : (
              <>
                {/* The form's aside holds the page's heading, and it has gone. */}
                <Wordmark />
                <Finishing isSlow={stage === "slow"} />
              </>
            )}
          </YStack>
        </YStack>
      </XStack>
    </PageScroll>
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
