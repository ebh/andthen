import { useNavigation } from "expo-router";
import type { ReactNode } from "react";
import { Button, H2, Paragraph, Spinner, Text, XStack, YStack, isWeb } from "tamagui";

import { MAX_PASSAGE_LENGTH } from "../../shared/validation";
import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useBlocksAnswered } from "../../client/hooks/useBlocks";
import { useHasWaited } from "../../client/hooks/useHasWaited";
import { useMyStories } from "../../client/hooks/useMyStories";
import { useStore } from "../../client/hooks/useStore";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import {
  MARGIN_GAP,
  MARGIN_WIDTH,
  RAIL_EDGE,
  RAIL_TOP,
  RAIL_WIDTH,
  STORY_COLUMN,
  pageSides,
  topRoomFor,
  wordmarkPlace,
} from "../../client/logic/storyLayout";
import { dataDeletion } from "../../client/services/dataDeletion";
import { createKeptValue } from "../../client/services/keptValue";
import { otherOpeningAuthors } from "../../client/services/myStories";
import { onScreenReturn } from "../../client/services/screenReturn";
import { onStoryStarted, storiesStarted } from "../../client/services/storyStart";
import { DeleteData } from "../domain-components/DeleteData";
import { MyStories, MyStoriesHeading } from "../domain-components/MyStories";
import { SignInStatus } from "../domain-components/SignInStatus";
import { secondaryButton } from "../shell/buttonStyles";
import { ContactLink } from "../shell/ContactLink";
import { PageBar, usePageBarRoom } from "../shell/PageBar";
import { PageDock } from "../shell/PageDock";
import { PageRail } from "../shell/PageRail";
import { PageScroll } from "../shell/PageScroll";
import { RouteButtonLink } from "../shell/RouteButtonLink";
import { SettingsLink } from "../shell/SettingsLink";
import { landingHeadlineStyle } from "../shell/textStyles";
import { Wordmark } from "../shell/Wordmark";
import { DataDeleted } from "./DataDeleted";

/** How wide the page for someone with no stories runs on a desk. */
const LANDING_WIDTH = 960;

/** Puts a 44px row's middle level with the wordmark's. */
const DESK_CORNER_TOP = RAIL_TOP - 8;

const HOW_IT_WORKS = [
  { name: "Start", rest: "with an opening passage" },
  { name: "Invite", rest: "friends with a link" },
  { name: "Take turns,", rest: `up to ${MAX_PASSAGE_LENGTH.toString()} characters each` },
];

/** How far down the page its reader was, for their way back from a story. */
const keptPlace = createKeptValue<number>();

// The new story is at the top of the list, so that is where the way back from it goes.
onStoryStarted(() => {
  keptPlace.drop();
});

/** `/`: the reader's stories, or what the app is for someone who has none, and the way to start one. */
export function Home() {
  const deletion = useStore(dataDeletion);

  // Above everything that changes with who is signed in, which signing out is about to do.
  return deletion.type === "done" ? (
    <DataDeleted account={deletion.account} apple={deletion.apple} />
  ) : (
    <>
      <HomePage deletionShows={deletion.type !== "idle"} />
      {/* Removed only as the reader goes to another page: what is above changes around it. */}
      {isWeb && <YStack ref={noteLeftPage} />}
    </>
  );
}

// Outside the component, so that it runs as the marker comes and goes and not on each render.
function noteLeftPage(marker: unknown): void {
  if (marker === null) {
    dataDeletion.markLeft();
  }
}

function HomePage({ deletionShows }: { deletionShows: boolean }) {
  const layout = useStoryLayout();
  const navigation = useNavigation();
  const { isSignedIn } = useAccountSession();
  const started = useStore(storiesStarted);
  const barRoom = usePageBarRoom(layout.kind !== "phone");
  // The native stack keeps this page mounted under a story, which may have changed the list.
  const {
    load: stories,
    reload,
    loadMore,
    moreStatus,
    refresh,
  } = useMyStories((listener) => onScreenReturn(navigation, listener));
  const blocksKnown = useBlocksAnswered(
    stories.type === "loaded" ? otherOpeningAuthors(stories.stories) : null,
  );
  const loading = stories.type === "loading" || (stories.type === "loaded" && !blocksKnown);
  const isNew = !loading && stories.type === "loaded" && stories.stories.length === 0;
  const desk = layout.kind === "desk";
  const phone = layout.kind === "phone";
  const landing = desk && (loading || isNew);
  const { left, right } = pageSides(layout);

  const start = (
    <RouteButtonLink href="/new-story" look={isNew ? "filled" : "outlined"}>
      Start a story
    </RouteButtonLink>
  );
  const account = (inline: boolean): ReactNode => (
    <SignInStatus onSignedOut={reload} hasStories={!isNew} inline={inline} />
  );

  // On iOS, coming back to this page from /sign-in through `dismissTo` leaves its scroll view
  // reporting and hit-testing the page about the header's height too high until something
  // scrolls it, so the first tap lands on nothing. A new scroll view on each change of sign-in
  // state starts the page at its true position.
  const scrollKey = `${isSignedIn === true ? "signed-in" : "signed-out"} ${started.toString()}`;

  return (
    <>
      <PageScroll
        key={scrollKey}
        startAt={keptPlace.get() ?? 0}
        onScrollPosition={({ y }) => {
          keptPlace.keep(y);
        }}
      >
        {/* Before the page's own parts and outside what a load changes, so that it holds still and keeps focus. */}
        {desk && (
          <XStack
            position="absolute"
            z={1}
            t={DESK_CORNER_TOP}
            l={layout.sideRoom + RAIL_WIDTH}
            r={layout.sideRoom + RAIL_EDGE}
            minH={44}
            items="center"
            justify="flex-end"
            gap="7"
            pointerEvents="box-none"
          >
            {isNew && account(true)}
            <SettingsLink />
          </XStack>
        )}
        {landing ? (
          <Landing left={wordmarkPlace(layout).left} settled={!loading}>
            {loading ? (
              <LoadingStories />
            ) : (
              <>
                <Pitch />
                {start}
                <HowItWorks across />
              </>
            )}
          </Landing>
        ) : (
          <YStack
            bg="background"
            grow={1}
            pl={left}
            pr={right}
            pt={isWeb ? topRoomFor(layout, barRoom) : 0}
            pb="7"
          >
            <YStack
              w="100%"
              self="center"
              {...(!phone && { maxW: STORY_COLUMN + MARGIN_GAP + MARGIN_WIDTH })}
            >
              <YStack
                w="100%"
                maxW={STORY_COLUMN}
                self={desk ? "flex-start" : "center"}
                pt={phone ? "4" : desk ? "0" : "6"}
                gap="4"
              >
                {loading && <LoadingStories />}
                {isNew && (
                  <>
                    <Pitch />
                    {!phone && <XStack>{start}</XStack>}
                    <HowItWorks />
                  </>
                )}
                {!loading && !isNew && stories.type === "loaded" && (
                  <MyStories
                    stories={stories.stories}
                    hasMore={stories.nextCursor !== null}
                    moreStatus={moreStatus}
                    refresh={refresh}
                    onShowMore={loadMore}
                    action={layout.kind === "pad" && start}
                  />
                )}
                {stories.type === "failed" && (
                  <>
                    <MyStoriesHeading>{layout.kind === "pad" && start}</MyStoriesHeading>
                    <YStack role="alert" gap="3" items="flex-start">
                      <Paragraph>Couldn’t load your stories.</Paragraph>
                      <Button {...secondaryButton} onPress={reload}>
                        Try again
                      </Button>
                    </YStack>
                  </>
                )}
                {/* A deletion causes loads, and must not leave the page while one runs. */}
                {!desk && (!loading || deletionShows) && (
                  <YStack mt="4" pt="4" gap="4" borderTopWidth={1} borderColor="soft">
                    {account(false)}
                    <ContactLink />
                    <DeleteData settled={!loading} />
                  </YStack>
                )}
              </YStack>
            </YStack>
          </YStack>
        )}
      </PageScroll>
      {desk && !landing && (
        <PageRail offset={layout.sideRoom} fillsHeight alone>
          <XStack shrink={0}>{start}</XStack>
          <YStack mt="auto" gap="4" pb="6" shrink={0}>
            {account(false)}
            <ContactLink />
            <DeleteData settled={!loading} />
          </YStack>
        </PageRail>
      )}
      {isWeb && !desk && (
        <PageBar hidden={false} wide={!phone} alone endsInText>
          <SettingsLink />
        </PageBar>
      )}
      {phone && !loading && <PageDock>{start}</PageDock>}
    </>
  );
}

interface LandingProps {
  left: number;
  settled: boolean;
  children: ReactNode;
}

/** A desk's page for someone with no stories, who has no use for a rail yet. */
function Landing({ left, settled, children }: LandingProps) {
  return (
    <YStack bg="background" grow={1} pl={left} pr={left} pt={RAIL_TOP} pb="7">
      <Wordmark isLink={false} />
      <YStack
        grow={1}
        w="100%"
        maxW={LANDING_WIDTH}
        self="center"
        justify="center"
        items="flex-start"
        gap="6"
        py="10"
      >
        {children}
      </YStack>
      <YStack gap="4">
        <ContactLink inline />
        <DeleteData settled={settled} />
      </YStack>
    </YStack>
  );
}

function LoadingStories() {
  const waited = useHasWaited();

  return (
    <YStack
      role="status"
      aria-label="Loading your stories"
      py="12"
      self="center"
      opacity={waited ? 1 : 0}
    >
      <Spinner color="primary" aria-label="Loading your stories" />
    </YStack>
  );
}

function Pitch() {
  return (
    <YStack gap="4" items="flex-start">
      <H2 {...landingHeadlineStyle} maxW={STORY_COLUMN}>
        Write it together, one turn at a time.
      </H2>
      <Paragraph fontSize="lg md:xl" lineHeight="lg md:xl" color="muted" maxW="narrow">
        One person starts a story. Everyone else adds a passage when it’s their turn.
      </Paragraph>
    </YStack>
  );
}

function HowItWorks({ across = false }: { across?: boolean }) {
  return (
    <YStack
      role="list"
      aria-label="How it works"
      w="100%"
      mt={across ? "9" : "3.5"}
      {...(across && { flexDirection: "row", gap: "7" })}
    >
      {HOW_IT_WORKS.map((step, index) => (
        <XStack
          key={step.name}
          role="listitem"
          gap="3.5"
          py="3"
          borderTopWidth={1}
          borderColor={across ? "border-color" : "soft"}
          {...(across && { flex: 1 })}
        >
          <Paragraph w="4" color="primary" fontWeight="600">
            {index + 1}
          </Paragraph>
          <Paragraph flex={1} color="muted">
            <Text fontWeight="600" color="color">
              {step.name}
            </Text>{" "}
            {step.rest}
          </Paragraph>
        </XStack>
      ))}
    </YStack>
  );
}
