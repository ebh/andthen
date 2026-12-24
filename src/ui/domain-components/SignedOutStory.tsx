import { useRouter } from "expo-router";
import { useState } from "react";
import { Button, H2, Paragraph, XStack, YStack } from "tamagui";

import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useStore } from "../../client/hooks/useStore";
import { SIGN_IN_FROM_STORY } from "../../client/logic/signInPath";
import { focusOrAnnounce } from "../../client/platform/platformFocus";
import { drafts } from "../../client/services/drafts";
import { storyAfterSignIn } from "../../client/services/storyAfterSignIn";
import { pageTitleStyle } from "../shell/textStyles";
import { YourStoriesLink } from "../shell/YourStoriesLink";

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
    <YStack gap="3" items="flex-start">
      <H2 ref={saySignedOut} tabIndex={-1} outlineStyle="none" {...pageTitleStyle}>
        {SIGNED_OUT}
      </H2>
      <Paragraph>Sign in again to go back to this story.</Paragraph>
      {hasDraft && <Paragraph color="muted">What you wrote is kept on this device.</Paragraph>}
      {failed && (
        <Paragraph role="alert" color="error">
          Couldn’t reach the sign-in service. Try again.
        </Paragraph>
      )}
      <XStack flexWrap="wrap" items="center" gap="4" pt="3">
        <Button size="xl" theme="brand" onPress={signIn}>
          Sign in
        </Button>
        <YourStoriesLink />
      </XStack>
    </YStack>
  );
}

// Outside the component, so that it runs once and not on each render.
function saySignedOut(heading: unknown): void {
  focusOrAnnounce(heading, SIGNED_OUT);
}
