import { useId, useRef, useState } from "react";
import { Button, H2, Paragraph, Text, YStack, type TamaguiElement } from "tamagui";

import { joinStory, type ApiFailure } from "../../client/api/api";
import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useNameEntry, type NameEntry } from "../../client/hooks/useNameEntry";
import { useUserName } from "../../client/hooks/useUserName";
import { joinOutcome } from "../../client/logic/joinOutcome";
import { isStoryFull, writersLine } from "../../client/logic/joinWords";
import { describeFailure, isSuspensionRefusal } from "../../client/logic/messages";
import { JOIN_CHOICES, joinKeptNameNotice } from "../../client/logic/userName";
import { SIGN_IN_FROM_STORY } from "../../client/logic/signInPath";
import { passageType } from "../../client/logic/passageFieldHeight";
import { updateThen } from "../../client/platform/platformCommit";
import { focusOrAnnounce } from "../../client/platform/platformFocus";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { useTermsOfService } from "../../client/hooks/useTermsOfService";
import { lacksLegalDocumentAcceptance } from "../../client/logic/termsOfService";
import type { OpeningAndWriters } from "../../client/services/story";
import { storyAfterSignIn } from "../../client/services/storyAfterSignIn";
import { COPYRIGHT_TERMS_ID, currentVersion } from "../../shared/legalDocuments";
import { MAX_PARTICIPANTS } from "../../shared/validation";
import {
  DOCKED_BUTTON_TEXT,
  buttonTextStyle,
  keepsFieldFocus,
  notYetButton,
  primaryButton,
} from "../shell/buttonStyles";
import { RouteButtonLink } from "../shell/RouteButtonLink";
import { RouteLink } from "../shell/RouteLink";
import { SimplePage, useIsActionDocked, useIsDockCrowded } from "../shell/SimplePage";
import { TextWithLinks } from "../shell/TextWithLinks";
import { bodyTextStyle, linkStyle, noteStyle, pageTitleStyle } from "../shell/textStyles";
import { BlocksLoadFailure } from "./BlocksLoadFailure";
import { CopyrightTermsSummary } from "./CopyrightTermsSummary";
import { NameField } from "./NameField";
import { Opening } from "./Opening";
import { SuspensionNotice } from "./SuspensionNotice";
import { TermsChangedAction } from "./TermsChangedAction";
import { TermsOfServiceGate } from "./TermsOfServiceGate";

interface JoinStoryProps {
  storyId: string;
  /** What may be seen of the story before joining it. An older Worker does not say. */
  story: OpeningAndWriters | null;
  /**
   * Called after the join, or when the story's page has something else to show. `notice` is what the
   * join did that this story doesn't show.
   */
  onJoined: (notice: string | null) => void;
}

const SUSPENDED_TITLE = "You can’t join this story";
const FULL_TITLE = "This story is full";

/**
 * What someone who hasn't joined a story sees: its opening, who is writing it and one button. They
 * may be a writer on a new device or after their session ended, so the page offers a sign-in too:
 * joining would make them a second person in the story.
 */
export function JoinStory({ storyId, story, onJoined }: JoinStoryProps) {
  const { isSignedIn } = useAccountSession();
  const name = useNameEntry(useUserName(), {
    isSignedIn: isSignedIn === true,
    choices: JOIN_CHOICES,
    writerNames: story?.writerNames,
  });
  const docked = useIsActionDocked();
  const crowded = useIsDockCrowded();
  // The choices of where a new name goes need the room, above the keyboard most of all.
  const scrollsWithPage = crowded || (docked && name.isChanging);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [refusedAsFull, setRefusedAsFull] = useState(false);
  const heading = useRef<TamaguiElement>(null);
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

  // Nothing on the page can get past it, so it leaves no way to try.
  const suspended = isSuspensionRefusal(failure);

  const buttonId = useId();
  const terms = useTermsOfService(buttonId);

  const join = (agreed = false): void => {
    const waits = submitting || name.step === "loading" || name.step === "failed";
    if (waits || terms.outdated) {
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
      const result = await joinStory(storyId, sent);
      const outcome = joinOutcome(result);
      setSubmitting(false);
      if (result.ok) {
        name.accepted(request);
        const keepingName = result.value.storiesWithNameTaken?.length ?? 0;
        onJoined(joinKeptNameNotice(request.displayName, keepingName));
      } else if (outcome.type !== "failed") {
        onJoined(null);
      } else if (lacksLegalDocumentAcceptance(outcome.failure)) {
        if (agreed) {
          terms.refusedAgain();
        } else {
          terms.ask();
        }
      } else if (!outcome.canRetry) {
        refuseForGood(outcome.failure);
      } else if (!name.refused(outcome.failure)) {
        setFailure(outcome.failure);
      }
    })();
  };

  /** Nothing gets past this refusal, so the button goes, and focus would go with it. */
  const refuseForGood = (refusal: ApiFailure): void => {
    const suspension = isSuspensionRefusal(refusal);
    updateThen(
      () => {
        if (suspension) {
          setFailure(refusal);
        } else {
          setRefusedAsFull(true);
        }
      },
      () => {
        focusOrAnnounce(heading.current, suspension ? SUSPENDED_TITLE : FULL_TITLE);
      },
    );
  };

  const pressJoin = (): void => {
    join();
  };

  const keepStory = (): void => {
    storyAfterSignIn.keep(storyId);
  };

  const addsName =
    docked &&
    (name.step === "ask" || name.isChanging) &&
    name.typed.trim() === "" &&
    error === null &&
    !full;
  // Nothing is agreed to where there is no button to agree with.
  const offersTerms = !full && !terms.outdated;
  const nameHint = addsName && !terms.outdated && (
    <Paragraph {...noteStyle} color="muted">
      Add your name to join.
    </Paragraph>
  );

  const page = (
    <SimplePage
      action={
        suspended ? undefined : (
          <>
            {offersTerms && !scrollsWithPage && <CopyrightTermsSummary ruled={!docked} />}
            {error !== null && !terms.outdated && (
              <Paragraph role="alert" {...noteStyle} {...DOCKED_BUTTON_TEXT} color="error">
                <TextWithLinks>{error}</TextWithLinks>
              </Paragraph>
            )}
            {!scrollsWithPage && nameHint}
            {full ? (
              <RouteButtonLink href="/new-story">Start a story</RouteButtonLink>
            ) : terms.outdated ? (
              <TermsChangedAction />
            ) : (
              <Button
                id={buttonId}
                {...(name.ready || submitting ? primaryButton : notYetButton)}
                {...(docked && { self: "stretch" })}
                aria-busy={submitting}
                onPress={pressJoin}
                {...keepsFieldFocus}
              >
                <Button.Text
                  {...DOCKED_BUTTON_TEXT}
                  {...buttonTextStyle}
                  color={name.ready || submitting ? "on-primary" : "muted"}
                >
                  {submitting ? "Joining…" : "Agree and join"}
                </Button.Text>
              </Button>
            )}
          </>
        )
      }
      below={
        !suspended &&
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
      <H2 ref={heading} tabIndex={-1} outlineStyle="none" {...pageTitleStyle}>
        {suspended ? SUSPENDED_TITLE : full ? FULL_TITLE : "Join this story"}
      </H2>
      {story !== null && <StoryToJoin story={story} />}
      {full && (
        <Paragraph {...(refusedAsFull && { role: "alert" })} {...bodyTextStyle}>
          It has {MAX_PARTICIPANTS} writers, the most a story can have.
        </Paragraph>
      )}
      {suspended && <SuspensionNotice said />}
      {!full && !suspended && (
        <>
          <Paragraph {...bodyTextStyle}>
            {story === null
              ? "Someone shared this story with you. Join to read it and add to it when it’s your turn."
              : writersLine(story.writerNames)}
          </Paragraph>
          {name.known !== null && !name.isChanging && (
            <Paragraph {...bodyTextStyle}>
              You’ll join as <Text fontWeight="600">{name.known}</Text>.
            </Paragraph>
          )}
          <NameField
            entry={nameEntry}
            onSubmit={pressJoin}
            submitting={submitting}
            signInHref={SIGN_IN_FROM_STORY}
            onSignIn={keepStory}
          />
          {scrollsWithPage && nameHint}
          {scrollsWithPage && offersTerms && <CopyrightTermsSummary />}
        </>
      )}
    </SimplePage>
  );

  return (
    <TermsOfServiceGate
      terms={terms}
      action="join"
      onAgreed={() => {
        join(true);
      }}
    >
      {page}
    </TermsOfServiceGate>
  );
}

function StoryToJoin({ story }: { story: OpeningAndWriters }) {
  const { fontSize, lineHeight } = passageType(useStoryLayout().kind !== "phone");

  return (
    <>
      <Paragraph fontFamily="story" fontSize={fontSize} lineHeight={`${lineHeight.toString()}px`}>
        <Opening
          text={story.opening}
          authorId={story.openingAuthorId}
          isMine={false}
          removed={story.openingRemoved}
        />
      </Paragraph>
      <BlocksLoadFailure hidesText={story.openingRemoved !== true} />
    </>
  );
}
