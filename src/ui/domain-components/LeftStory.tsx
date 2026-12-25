import { useId } from "react";
import { Button, H2, Paragraph, YStack } from "tamagui";

import { useRejoin } from "../../client/hooks/useRejoin";
import { useTermsOfService } from "../../client/hooks/useTermsOfService";
import { isolated } from "../../client/logic/turnSummary";
import { focusOrAnnounce } from "../../client/platform/platformFocus";
import { DOCKED_BUTTON_TEXT, buttonTextStyle, primaryButton } from "../shell/buttonStyles";
import { RouteButtonLink } from "../shell/RouteButtonLink";
import { SimplePage, useIsActionDocked, useIsDockCrowded } from "../shell/SimplePage";
import { bodyTextStyle, noteStyle, pageTitleStyle } from "../shell/textStyles";
import { BlocksLoadFailure } from "./BlocksLoadFailure";
import { CopyrightTermsSummary } from "./CopyrightTermsSummary";
import { Opening } from "./Opening";
import { TermsChangedAction } from "./TermsChangedAction";
import { TermsOfServiceGate } from "./TermsOfServiceGate";

interface LeftStoryProps {
  storyId: string;
  /** The name the writer had in the story. */
  displayName: string;
  /** The story's first passage, to tell which story this is. */
  opening: string;
  /** The user ID of the opening's author: the user may have blocked them. Missing means unknown. */
  openingAuthorId: string | undefined;
  openingIsMine: boolean;
  openingRemoved?: boolean | undefined;
  needsCopyrightTerms: boolean;
  /** Whether this page takes the place of the story the writer had open. */
  replacesStory: boolean;
  /** Whether the last load of the story failed. */
  refreshFailed: boolean;
  retrying: boolean;
  onTryAgain: () => void;
  /** Called after the rejoin, or when the story's page has something else to show. */
  onRejoined: () => void;
}

const LEFT = "You left this story";

/** What a writer who left a story sees at its address, at once and whenever they come back. */
export function LeftStory({
  storyId,
  displayName,
  opening,
  openingAuthorId,
  openingIsMine,
  openingRemoved,
  needsCopyrightTerms,
  replacesStory,
  refreshFailed,
  retrying,
  onTryAgain,
  onRejoined,
}: LeftStoryProps) {
  const buttonId = useId();
  const terms = useTermsOfService(buttonId);
  const docked = useIsActionDocked();
  const scrollsWithPage = useIsDockCrowded();
  const control = useRejoin({
    storyId,
    needsCopyrightTerms,
    onRejoined,
    onTermsMissing: terms.ask,
    onTermsRefusedAgain: terms.refusedAgain,
  });
  const { rejoin, rejoinAgreed, rejoining, rejoined, error, full, copyrightTermsAppeared } =
    control;
  // The writer is in the story again, and this page is all there is of it until it loads.
  const storyUnloaded = rejoined && refreshFailed;
  const asName = `ejoin as ${isolated(displayName)}`;
  const summary = !full && !terms.outdated && !storyUnloaded && needsCopyrightTerms && (
    <CopyrightTermsSummary ruled={!docked} />
  );

  const page = (
    <SimplePage
      action={
        <>
          {!scrollsWithPage && summary}
          {/* Always there, because a screen reader often misses a status that appears whole. */}
          <YStack role="status">
            {copyrightTermsAppeared && (
              <Paragraph {...noteStyle} color="muted">
                Agree to the copyright terms to rejoin.
              </Paragraph>
            )}
          </YStack>
          {error !== null && !terms.outdated && (
            <Paragraph role="alert" {...noteStyle} {...DOCKED_BUTTON_TEXT} color="error">
              {error}
            </Paragraph>
          )}
          {full ? (
            <RouteButtonLink href="/new-story">Start a story</RouteButtonLink>
          ) : terms.outdated ? (
            <TermsChangedAction />
          ) : storyUnloaded ? (
            <LoadAgain retrying={retrying} onPress={onTryAgain} docked={docked} />
          ) : (
            <Button
              id={buttonId}
              {...primaryButton}
              {...(docked && { self: "stretch" })}
              aria-busy={rejoining}
              onPress={rejoin}
            >
              <Button.Text
                {...DOCKED_BUTTON_TEXT}
                {...buttonTextStyle}
                color="on-primary"
                text="center"
              >
                {rejoining
                  ? "Rejoining…"
                  : needsCopyrightTerms
                    ? `Agree and r${asName}`
                    : `R${asName}`}
              </Button.Text>
            </Button>
          )}
        </>
      }
    >
      <H2
        {...(replacesStory && {
          ref: sayTheyLeft,
          tabIndex: -1,
          outlineStyle: "none",
        })}
        {...pageTitleStyle}
        // Any larger and iOS breaks "rejoined" in two.
        {...(storyUnloaded && { maxFontSizeMultiplier: 2 })}
      >
        {storyUnloaded ? "You rejoined this story" : LEFT}
      </H2>
      <Paragraph fontFamily="story" fontSize="lg" lineHeight="lg" color="muted" numberOfLines={3}>
        <Opening
          text={opening}
          authorId={openingAuthorId}
          isMine={openingIsMine}
          removed={openingRemoved}
          quoted
        />
      </Paragraph>
      <BlocksLoadFailure
        hidesText={openingAuthorId !== undefined && !openingIsMine && openingRemoved !== true}
      />
      {!storyUnloaded && (
        <Paragraph {...bodyTextStyle}>
          Any passages you added stay in it under your name.
          {!full && " If you rejoin, you take the last place in the turn order."}
        </Paragraph>
      )}
      {scrollsWithPage && summary}
    </SimplePage>
  );

  return (
    <TermsOfServiceGate terms={terms} action="rejoin" onAgreed={rejoinAgreed}>
      {page}
    </TermsOfServiceGate>
  );
}

interface LoadAgainProps {
  retrying: boolean;
  docked: boolean;
  onPress: () => void;
}

function LoadAgain({ retrying, docked, onPress }: LoadAgainProps) {
  return (
    <>
      {retrying ? (
        <Paragraph key="trying" role="status" {...noteStyle} {...DOCKED_BUTTON_TEXT} color="muted">
          Opening the story…
        </Paragraph>
      ) : (
        <Paragraph key="failure" role="alert" {...noteStyle} {...DOCKED_BUTTON_TEXT} color="error">
          Couldn’t load the story. Try again.
        </Paragraph>
      )}
      <Button
        {...primaryButton}
        {...(docked && { self: "stretch" })}
        aria-busy={retrying}
        onPress={onPress}
      >
        <Button.Text {...DOCKED_BUTTON_TEXT} {...buttonTextStyle} color="on-primary">
          {retrying ? "Trying…" : "Try again"}
        </Button.Text>
      </Button>
    </>
  );
}

// Outside the component, so that it runs once and not on each render.
function sayTheyLeft(heading: unknown): void {
  focusOrAnnounce(heading, LEFT);
}
