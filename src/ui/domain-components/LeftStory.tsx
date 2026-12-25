import { Button, H2, Paragraph } from "tamagui";

import { useRejoin } from "../../client/hooks/useRejoin";
import { isolated } from "../../client/logic/turnSummary";
import { focusOrAnnounce } from "../../client/platform/platformFocus";
import { primaryButton } from "../shell/buttonStyles";
import { RouteButtonLink } from "../shell/RouteButtonLink";
import { SimplePage } from "../shell/SimplePage";
import { bodyTextStyle, noteStyle, pageTitleStyle } from "../shell/textStyles";
import { BlocksLoadFailure } from "./BlocksLoadFailure";
import { Opening } from "./Opening";

interface LeftStoryProps {
  storyId: string;
  /** The name the writer had in the story. */
  displayName: string;
  /** The story's first passage, to tell which story this is. */
  opening: string;
  /** The user ID of the opening's author: the user may have blocked them. Missing means unknown. */
  openingAuthorId: string | undefined;
  openingIsMine: boolean;
  /** Whether this page takes the place of the story the writer had open. */
  replacesStory: boolean;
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
  replacesStory,
  onRejoined,
}: LeftStoryProps) {
  const { rejoin, rejoining, error, full } = useRejoin(storyId, onRejoined);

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
            <Button {...primaryButton} aria-busy={rejoining} onPress={rejoin}>
              {rejoining ? "Rejoining…" : `Rejoin as ${isolated(displayName)}`}
            </Button>
          )}
        </>
      }
    >
      <H2
        {...(replacesStory && { ref: sayTheyLeft, tabIndex: -1, outlineStyle: "none" })}
        {...pageTitleStyle}
      >
        {LEFT}
      </H2>
      <Paragraph fontFamily="story" fontSize="lg" lineHeight="lg" color="muted" numberOfLines={3}>
        <Opening text={opening} authorId={openingAuthorId} isMine={openingIsMine} quoted />
      </Paragraph>
      <BlocksLoadFailure hidesText={openingAuthorId !== undefined && !openingIsMine} />
      <Paragraph {...bodyTextStyle}>
        Any passages you added stay in it under your name.
        {!full && " If you rejoin, you take the last place in the turn order."}
      </Paragraph>
    </SimplePage>
  );
}

// Outside the component, so that it runs once and not on each render.
function sayTheyLeft(heading: unknown): void {
  focusOrAnnounce(heading, LEFT);
}
