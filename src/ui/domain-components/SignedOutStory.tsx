import { useRouter } from "expo-router";
import { useState } from "react";
import { Button, H2, Paragraph } from "tamagui";

import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useStore } from "../../client/hooks/useStore";
import { SIGN_IN_FROM_STORY } from "../../client/logic/signInPath";
import { focusOrAnnounce } from "../../client/platform/platformFocus";
import { drafts } from "../../client/services/drafts";
import { storyAfterSignIn } from "../../client/services/storyAfterSignIn";
import { primaryButton } from "../shell/buttonStyles";
import { SimplePage } from "../shell/SimplePage";
import { bodyTextStyle, noteStyle, pageTitleStyle } from "../shell/textStyles";

const SIGNED_OUT = "You’ve been signed out";

interface SignedOutStoryProps {
  storyId: string;
  /** Who the reader was in the story, or null when this page never showed it. */
  participantId: string | null;
}

/** What a story's page turns into when the reader's session ends: a way to sign in and come back. */
export function SignedOutStory({ storyId, participantId }: SignedOutStoryProps) {
  const router = useRouter();
  const { isSignedIn, end } = useAccountSession();
  const [failed, setFailed] = useState(false);
  // "Sign out" in another tab clears the drafts just after it ends the session.
  useStore(drafts.changesElsewhere);
  const hasDraft = participantId !== null && drafts.read(participantId).text.trim() !== "";

  const signIn = (): void => {
    setFailed(false);
    void (async () => {
      try {
        // The server refused a session that is still here. The sign-in page would take it for a
        // finished sign-in and come straight back.
        if (isSignedIn === true) {
          await end();
        }
        storyAfterSignIn.keep(storyId);
        router.push(SIGN_IN_FROM_STORY);
      } catch {
        setFailed(true);
      }
    })();
  };

  return (
    <SimplePage
      action={
        <>
          {failed && (
            <Paragraph role="alert" {...noteStyle} color="error">
              Couldn’t reach the sign-in service. Try again.
            </Paragraph>
          )}
          <Button {...primaryButton} onPress={signIn}>
            Sign in
          </Button>
        </>
      }
    >
      <H2 ref={saySignedOut} tabIndex={-1} outlineStyle="none" {...pageTitleStyle}>
        {SIGNED_OUT}
      </H2>
      <Paragraph {...bodyTextStyle}>Sign in again to go back to this story.</Paragraph>
      {hasDraft && (
        <Paragraph {...noteStyle} color="muted">
          What you wrote is kept on this device.
        </Paragraph>
      )}
    </SimplePage>
  );
}

// Outside the component, so that it runs once and not on each render.
function saySignedOut(heading: unknown): void {
  focusOrAnnounce(heading, SIGNED_OUT);
}
