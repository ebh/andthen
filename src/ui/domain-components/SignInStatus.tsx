import { useUser } from "@clerk/expo";
import { useState } from "react";
import { Button, Paragraph, YStack } from "tamagui";

import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useStore } from "../../client/hooks/useStore";
import { dataDeletion } from "../../client/services/dataDeletion";
import { drafts } from "../../client/services/drafts";
import { useTurnAlerts } from "../../client/services/turnAlerts";
import { textButton } from "../shell/buttonStyles";
import { RouteLink } from "../shell/RouteLink";
import { linkStyle, noteStyle } from "../shell/textStyles";

interface SignInStatusProps {
  /** Called after Clerk has signed out, so the page can reload what the account showed. */
  onSignedOut: () => void;
  /** Whether stories are listed here, which an account would bring to other devices. */
  hasStories: boolean;
  /** Sets everything on one line, for a page's header. */
  inline?: boolean;
}

const ON_ONE_LINE = {
  flexDirection: "row",
  flexWrap: "wrap",
  items: "center",
  columnGap: "3",
} as const;

/**
 * Where the home page offers sign-in, or shows who is signed in with a quiet way to sign out.
 * Until Clerk has loaded it can't tell the two apart, so it holds the height and shows nothing,
 * which keeps what is around it from shifting when the answer arrives.
 */
export function SignInStatus({ onSignedOut, hasStories, inline = false }: SignInStatusProps) {
  const { isLoaded, isSignedIn, end } = useAccountSession();
  const { user } = useUser();
  const { turnOff } = useTurnAlerts();
  const [signingOut, setSigningOut] = useState(false);
  const [failed, setFailed] = useState(false);
  const deleting = useStore(dataDeletion).type === "deleting";

  if (!isLoaded) {
    return <YStack minH={48} />;
  }

  if (isSignedIn !== true) {
    return (
      <YStack minH={48} items="flex-start" {...(inline && ON_ONE_LINE)}>
        <Paragraph {...noteStyle} color="muted">
          {hasStories ? "Use your stories on all your devices" : "Already have stories?"}
        </Paragraph>
        <RouteLink href="/sign-in" {...linkStyle} {...(inline && noteStyle)}>
          Sign in
        </RouteLink>
      </YStack>
    );
  }

  const leave = (): void => {
    setSigningOut(true);
    setFailed(false);
    void (async () => {
      try {
        // Alerts go off while the session can still authorise the Worker to delete this browser's
        // push subscription; once signed out the Worker could no longer tell whose it is.
        await end(async () => {
          if (!(await turnOff())) {
            throw new Error("Turn notifications are still on");
          }
        });
        // Not when a session ends by itself: its writer still finds their words on their return.
        drafts.clearAll();
        dataDeletion.finish();
        onSignedOut();
      } catch {
        setFailed(true);
      }
      setSigningOut(false);
    })();
  };

  return (
    <YStack minH={48} items="flex-start" {...(inline && ON_ONE_LINE)}>
      <Paragraph {...noteStyle} color="muted">
        {user?.primaryEmailAddress?.emailAddress ?? "Signed in"}
      </Paragraph>
      <Button {...textButton} disabled={signingOut || deleting} onPress={leave}>
        {signingOut ? "Signing out…" : "Sign out"}
      </Button>
      <Paragraph role="alert" {...noteStyle} color="error">
        {failed ? "Couldn’t sign out. Try again." : null}
      </Paragraph>
    </YStack>
  );
}
