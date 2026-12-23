import { useAuth, useUser } from "@clerk/expo";
import { useState } from "react";
import { Button, Paragraph, XStack, YStack } from "tamagui";

import { drafts } from "../../client/services/drafts";
import { useTurnAlerts } from "../../client/services/turnAlerts";
import { RouteLink } from "../shell/RouteLink";

interface SignInStatusProps {
  /** Called after Clerk has signed out, so the page can reload what the account showed. */
  onSignedOut: () => void;
}

/**
 * Where the home page offers sign-in, or shows who is signed in with a quiet way to sign out.
 * Until Clerk has loaded it can't tell the two apart, so it holds the signed-out height and shows
 * nothing, which keeps the page below from shifting when the answer arrives.
 */
export function SignInStatus({ onSignedOut }: SignInStatusProps) {
  const { isLoaded, isSignedIn, signOut } = useAuth();
  const { user } = useUser();
  const { turnOff } = useTurnAlerts();
  const [signingOut, setSigningOut] = useState(false);
  const [failed, setFailed] = useState(false);

  if (!isLoaded) {
    return <YStack mt="4" minH="12" />;
  }

  if (!isSignedIn) {
    return (
      <YStack mt="4" gap="2" items="flex-start">
        <Paragraph color="muted">Use your stories on all your devices</Paragraph>
        <RouteLink href="/sign-in">Sign in</RouteLink>
      </YStack>
    );
  }

  // Alerts go off while the session can still authorise the Worker to delete this browser's push
  // subscription; once signed out the Worker could no longer tell whose it is.
  const leave = (): void => {
    setSigningOut(true);
    setFailed(false);
    void (async () => {
      try {
        if (!(await turnOff())) {
          throw new Error("Turn notifications are still on");
        }
        await signOut();
        // Not when a session ends by itself: its writer still finds their words on their return.
        drafts.clearAll();
        onSignedOut();
      } catch {
        setFailed(true);
      }
      setSigningOut(false);
    })();
  };

  return (
    <YStack mt="4" gap="2" items="flex-start">
      <XStack items="center" flexWrap="wrap" columnGap="3">
        <Paragraph color="muted">
          {user?.primaryEmailAddress?.emailAddress ?? "Signed in"}
        </Paragraph>
        <Button size="xl" variant="quiet" px="0" disabled={signingOut} onPress={leave}>
          {signingOut ? "Signing out…" : "Sign out"}
        </Button>
      </XStack>
      <Paragraph role="alert" minH="6" color="error">
        {failed ? "Couldn’t sign out. Try again." : null}
      </Paragraph>
    </YStack>
  );
}
