import { useNavigation } from "expo-router";
import { useState, type ReactNode } from "react";
import { Button, H2, Paragraph, Spinner, Text, XStack, YStack, isWeb } from "tamagui";

import { MAX_PASSAGE_LENGTH } from "../../shared/validation";
import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useBlocksAnswered } from "../../client/hooks/useBlocks";
import { useHasWaited } from "../../client/hooks/useHasWaited";
import { useMyStories } from "../../client/hooks/useMyStories";
import { useStore } from "../../client/hooks/useStore";
import { useFontScale } from "../../client/hooks/useFontScale";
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
import { createKeptValue, onKeptValuesDropped } from "../../client/services/keptValue";
import { otherOpeningAuthors } from "../../client/services/myStories";
import { createHeldData } from "../../client/services/heldData";
import { onScreenReturn } from "../../client/services/screenReturn";
import { createStore, type WritableStore } from "../../client/services/store";
import { onStoryStarted, storiesStarted } from "../../client/services/storyStart";
import { AlreadyHaveStories } from "../domain-components/AlreadyHaveStories";
import { MyStories, MyStoriesHeading } from "../domain-components/MyStories";
import { SettingsOutcome } from "../domain-components/SettingsOutcome";
import { secondaryButton } from "../shell/buttonStyles";
import { PageBar, usePageBarRoom } from "../shell/PageBar";
import { PageDock } from "../shell/PageDock";
import { PageRail } from "../shell/PageRail";
import { PageScroll } from "../shell/PageScroll";
import { RouteButtonLink } from "../shell/RouteButtonLink";
import { SettingsLink } from "../shell/SettingsLink";
import { HEADLINE_MAX_SCALE, landingHeadlineStyle } from "../shell/textStyles";
import { Wordmark } from "../shell/Wordmark";

/** Any height but none: iOS hides from VoiceOver what is inside a view with no height. */
const OUTCOME_ROOM = 400;

/** How wide the page for someone with no stories runs on a desk. */
const LANDING_WIDTH = 960;
// Holds either half of the headline at a phone's size and no word more, so that it breaks after the
// comma wherever a half fits.
const HALF_HEADLINE_WIDTH = 340;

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

// The settings then open with what they have to ask the server for.
const askedForSettings = createHeldData(() => () => undefined);

/** How many times the page has had to start again at its top while it has been open. */
const timesRestarted: WritableStore<number> = createStore(0, () => {
  const stops = [onKeptValuesDropped(restart), askedForSettings.subscribe(() => undefined)];

  return () => {
    for (const stop of stops) {
      stop();
    }
  };
});

function restart(): void {
  timesRestarted.update((count) => count + 1);
}

/** `/`: the reader's stories, or what the app is for someone who has none, and the way to start one. */
export function Home() {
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
  const [outcomeHeight, setOutcomeHeight] = useState(0);

  const start = (
    <RouteButtonLink href="/new-story" look={isNew ? "filled" : "outlined"}>
      Start a story
    </RouteButtonLink>
  );

  const restarted = useStore(timesRestarted);

  // On iOS, coming back to this page from /sign-in through `dismissTo` leaves its scroll view
  // reporting and hit-testing the page about the header's height too high until something
  // scrolls it, so the first tap lands on nothing. A new scroll view on each change of sign-in
  // state starts the page at its true position. So does one when what is kept is dropped, as a
  // deletion in Settings does: the list then loads under that page, the button docked here goes
  // while it does, and iOS leaves the large title collapsed on a scroll view that changes height
  // out of sight.
  const scrollKey = `${isSignedIn === true ? "signed-in" : "signed-out"} ${started.toString()} ${restarted.toString()}`;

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
            {isNew && <AlreadyHaveStories inline />}
            <SettingsLink />
          </XStack>
        )}
        {landing ? (
          <Landing left={wordmarkPlace(layout).left}>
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
                {!desk && isNew && <AlreadyHaveStories />}
              </YStack>
            </YStack>
            {/* Lets the foot of the page be scrolled clear of the message laid over it. */}
            <YStack h={outcomeHeight} />
          </YStack>
        )}
      </PageScroll>
      {desk && !landing && (
        <PageRail offset={layout.sideRoom} fillsHeight alone>
          <XStack shrink={0}>{start}</XStack>
        </PageRail>
      )}
      {isWeb && !desk && (
        <PageBar hidden={false} wide={!phone} alone endsInText>
          <SettingsLink />
        </PageBar>
      )}
      {/* Laid over the foot of the page, so that it moves nothing. */}
      <YStack
        position="relative"
        z={30}
        h={OUTCOME_ROOM}
        mt={-OUTCOME_ROOM}
        // A page with no rail has its content in the middle.
        pl={phone || landing ? 0 : left}
        pr={phone || landing ? 0 : right}
        justify="flex-end"
        pointerEvents="box-none"
      >
        <YStack
          w="100%"
          self="center"
          pointerEvents="box-none"
          {...(!phone && !landing && { maxW: STORY_COLUMN + MARGIN_GAP + MARGIN_WIDTH })}
        >
          <YStack
            w="100%"
            self={desk && !landing ? "flex-start" : "center"}
            maxW={STORY_COLUMN}
            pointerEvents="box-none"
          >
            <SettingsOutcome aboveOther={phone && !loading} onHeight={setOutcomeHeight} />
          </YStack>
        </YStack>
      </YStack>
      {phone && !loading && <PageDock>{start}</PageDock>}
    </>
  );
}

interface LandingProps {
  left: number;
  children: ReactNode;
}

/** A desk's page for someone with no stories, who has no use for a rail yet. */
function Landing({ left, children }: LandingProps) {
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
  const phone = useStoryLayout().kind === "phone";
  const introSize = phone ? "lg" : "xl";
  const fontScale = useFontScale();

  return (
    <YStack gap="4" items="flex-start">
      <H2
        {...landingHeadlineStyle(phone)}
        maxW={phone ? HALF_HEADLINE_WIDTH * Math.min(fontScale, HEADLINE_MAX_SCALE) : STORY_COLUMN}
      >
        {/* The last two words stay together, or a narrow screen leaves "time." alone. */}
        {"Write it together, one turn at a\u00A0time."}
      </H2>
      <Paragraph fontSize={introSize} lineHeight={introSize} color="muted" maxW="narrow">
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
