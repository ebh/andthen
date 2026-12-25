import { useState } from "react";
import { Button, H2, Paragraph, Text, YStack } from "tamagui";

import { joinStory, type ApiFailure } from "../../client/api/api";
import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useNameEntry, type NameEntry } from "../../client/hooks/useNameEntry";
import { useUserName } from "../../client/hooks/useUserName";
import { joinOutcome } from "../../client/logic/joinOutcome";
import { isStoryFull, writersLine } from "../../client/logic/joinWords";
import { describeFailure } from "../../client/logic/messages";
import { SIGN_IN_FROM_STORY } from "../../client/logic/signInPath";
import { passageType } from "../../client/logic/passageFieldHeight";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import type { OpeningAndWriters } from "../../client/services/story";
import { storyAfterSignIn } from "../../client/services/storyAfterSignIn";
import { COPYRIGHT_TERMS_ID, currentVersion } from "../../shared/legalDocuments";
import { MAX_PARTICIPANTS } from "../../shared/validation";
import { keepsFieldFocus, notYetButton, primaryButton } from "../shell/buttonStyles";
import { RouteButtonLink } from "../shell/RouteButtonLink";
import { RouteLink } from "../shell/RouteLink";
import { SimplePage, useIsActionDocked } from "../shell/SimplePage";
import { bodyTextStyle, linkStyle, noteStyle, pageTitleStyle } from "../shell/textStyles";
import { BlocksLoadFailure } from "./BlocksLoadFailure";
import { NameField } from "./NameField";
import { Opening } from "./Opening";

interface JoinStoryProps {
  storyId: string;
  /** What may be seen of the story before joining it. An older Worker does not say. */
  story: OpeningAndWriters | null;
  /** Called after the join, or when the story's page has something else to show. */
  onJoined: () => void;
}

/**
 * What someone who hasn't joined a story sees: its opening, who is writing it and one button. They
 * may be a writer on a new device or after their session ended, so the page offers a sign-in too:
 * joining would make them a second person in the story.
 */
export function JoinStory({ storyId, story, onJoined }: JoinStoryProps) {
  const { isSignedIn } = useAccountSession();
  const name = useNameEntry(useUserName(), isSignedIn === true);
  const docked = useIsActionDocked();
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [refusedAsFull, setRefusedAsFull] = useState(false);
  // The name's block says it when the name is what is wrong.
  const nameSaysIt = name.problem !== null || name.step === "failed";
  const error = failure === null || nameSaysIt ? null : describeFailure(failure);
  const nameEntry: NameEntry = {
    ...name,
    type(text) {
      name.type(text);
      setFailure(null);
    },
  };
  const full = refusedAsFull || (story !== null && isStoryFull(story.writerNames));

  const join = (): void => {
    if (submitting || name.step === "loading" || name.step === "failed") {
      return;
    }

    const request = name.forRequest();
    setFailure(null);
    if (request === null) {
      return;
    }

    setSubmitting(true);
    void (async () => {
      const { version } = currentVersion(COPYRIGHT_TERMS_ID);
      const sent = { ...request, copyrightTermsVersion: version };
      const outcome = joinOutcome(await joinStory(storyId, sent));
      setSubmitting(false);
      if (outcome.type !== "failed") {
        onJoined();
      } else if (!outcome.canRetry) {
        setRefusedAsFull(true);
      } else if (!name.refused(outcome.failure)) {
        setFailure(outcome.failure);
      }
    })();
  };

  const keepStory = (): void => {
    storyAfterSignIn.keep(storyId);
  };

  return (
    <SimplePage
      action={
        <>
          {error !== null && (
            <Paragraph role="alert" {...noteStyle} color="error">
              {error}
            </Paragraph>
          )}
          {full ? (
            <RouteButtonLink href="/new-story">Start a story</RouteButtonLink>
          ) : (
            <>
              {docked && name.step === "ask" && name.typed.trim() === "" && error === null && (
                <Paragraph {...noteStyle} color="muted">
                  Add your name to join.
                </Paragraph>
              )}
              <Button
                {...(name.ready || submitting ? primaryButton : notYetButton)}
                aria-busy={submitting}
                onPress={join}
                {...keepsFieldFocus}
              >
                {submitting ? "Joining…" : "Join the story"}
              </Button>
            </>
          )}
        </>
      }
      below={
        isSignedIn === false &&
        name.problem?.offersSignIn !== true && (
          <YStack pt="5" items="flex-start">
            <Paragraph {...noteStyle} color="muted">
              Already writing in this story?
            </Paragraph>
            <RouteLink href={SIGN_IN_FROM_STORY} onPress={keepStory} {...linkStyle}>
              Sign in
            </RouteLink>
          </YStack>
        )
      }
    >
      <H2 {...pageTitleStyle}>{full ? "This story is full" : "Join this story"}</H2>
      {story !== null && <StoryToJoin story={story} />}
      {full && (
        <Paragraph {...(refusedAsFull && { role: "alert" })} {...bodyTextStyle}>
          It has {MAX_PARTICIPANTS} writers, the most a story can have.
        </Paragraph>
      )}
      {!full && (
        <>
          <Paragraph {...bodyTextStyle}>
            {story === null
              ? "Someone shared this story with you. Join to read it and add to it when it’s your turn."
              : writersLine(story.writerNames)}
          </Paragraph>
          {name.known !== null && (
            <Paragraph {...bodyTextStyle}>
              You’ll join as <Text fontWeight="600">{name.known}</Text>.
            </Paragraph>
          )}
          <NameField
            entry={nameEntry}
            onSubmit={join}
            submitting={submitting}
            signInHref={SIGN_IN_FROM_STORY}
            onSignIn={keepStory}
          />
        </>
      )}
    </SimplePage>
  );
}

function StoryToJoin({ story }: { story: OpeningAndWriters }) {
  const { fontSize, lineHeight } = passageType(useStoryLayout().kind !== "phone");

  return (
    <>
      <Paragraph fontFamily="story" fontSize={fontSize} lineHeight={`${lineHeight.toString()}px`}>
        <Opening text={story.opening} authorId={story.openingAuthorId} isMine={false} />
      </Paragraph>
      <BlocksLoadFailure hidesText />
    </>
  );
}
