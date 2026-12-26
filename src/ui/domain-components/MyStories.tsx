import type { ReactNode } from "react";
import { Button, H2, Paragraph, XStack, YStack } from "tamagui";

import { describeStatus } from "../../client/logic/format";
import {
  otherOpeningAuthors,
  type MoreStoriesStatus,
  type RefreshStatus,
} from "../../client/services/myStories";
import { useNow } from "../../client/hooks/useNow";
import type { StorySummary } from "../../shared/api";
import { BlocksLoadFailure } from "./BlocksLoadFailure";
import { Opening } from "./Opening";
import { secondaryButton } from "../shell/buttonStyles";
import { RouteRowLink } from "../shell/RouteRowLink";
import { pageTitleStyle } from "../shell/textStyles";

interface MyStoriesProps {
  /** The stories to list, in the order to show them. */
  stories: readonly StorySummary[];
  /** Whether the list goes on past `stories`. */
  hasMore: boolean;
  moreStatus: MoreStoriesStatus;
  refresh: RefreshStatus;
  onShowMore: () => void;
  /** Stands at the end of the heading's row. */
  action?: ReactNode;
}

const CLOCK_TICK_MS = 10_000;

/** The stories this browser is in, each a link to its page, with whose turn it is. */
export function MyStories({
  stories,
  hasMore,
  moreStatus,
  refresh,
  onShowMore,
  action,
}: MyStoriesProps) {
  const now = useNow(CLOCK_TICK_MS);

  return (
    <YStack role="region" aria-label="Your stories" gap="3.5">
      <MyStoriesHeading>
        <RefreshLine refresh={refresh} />
        {action}
      </MyStoriesHeading>
      <BlocksLoadFailure hidesText={otherOpeningAuthors(stories).length > 0} />
      <YStack role="list" borderTopWidth={1} borderColor="border-color">
        {stories.map((story) => (
          <YStack key={story.id} borderBottomWidth={1} borderColor="border-color">
            <XStack
              role="listitem"
              theme={story.isMyTurn ? "level2" : null}
              bg={story.isMyTurn ? "background" : "transparent"}
            >
              <YStack w="1" bg={story.isMyTurn ? "primary" : "transparent"} />
              <RouteRowLink href={`/${story.id}`}>
                <YStack gap="1" py="4" px="4">
                  <Paragraph
                    fontSize="sm"
                    lineHeight="sm"
                    color={story.isMyTurn ? "primary" : "muted"}
                    fontWeight={story.isMyTurn ? "600" : "400"}
                  >
                    {describeStatus(story, now)}
                  </Paragraph>
                  <Paragraph fontFamily="story" fontSize="lg" lineHeight="lg" numberOfLines={2}>
                    <Opening
                      text={story.opening}
                      authorId={story.openingAuthorId}
                      isMine={story.openingIsMine === true}
                      removed={story.openingRemoved}
                    />
                  </Paragraph>
                </YStack>
              </RouteRowLink>
            </XStack>
          </YStack>
        ))}
      </YStack>
      {hasMore && (
        <YStack gap="2" items="flex-start">
          <Button {...secondaryButton} disabled={moreStatus === "loading"} onPress={onShowMore}>
            {moreStatus === "loading" ? "Loading…" : "Show more"}
          </Button>
          <Paragraph role="alert" minH="6" color="error">
            {moreStatus === "failed" ? "Couldn’t load more stories. Try again." : ""}
          </Paragraph>
        </YStack>
      )}
    </YStack>
  );
}

/** The list's title, with what belongs beside it. */
export function MyStoriesHeading({ children }: { children?: ReactNode }) {
  return (
    <XStack flexWrap="wrap" items="center" gap="3" minH={48}>
      <H2 {...pageTitleStyle} grow={1}>
        Your stories
      </H2>
      {children}
    </XStack>
  );
}

/**
 * Says that the list may be an old one. Its two short lines fit beside the heading, within its height,
 * so nothing moves as they come and go.
 */
function RefreshLine({ refresh }: { refresh: RefreshStatus }) {
  return (
    <YStack role="status" items="flex-end">
      {refresh !== "ok" && <Paragraph {...REFRESH_STYLE}>Couldn’t refresh.</Paragraph>}
      {refresh === "retrying" && <Paragraph {...REFRESH_STYLE}>Trying again…</Paragraph>}
    </YStack>
  );
}

const REFRESH_STYLE = { color: "muted", fontSize: 12, lineHeight: "16px" } as const;
