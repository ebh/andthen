import { useNavigation, useRouter } from "expo-router";
import { useId, useRef, useState } from "react";
import { Keyboard } from "react-native";
import {
  Button,
  Form,
  H2,
  Label,
  Paragraph,
  Spinner,
  type TamaguiElement,
  Text,
  isWeb,
  useMedia,
  XStack,
  YStack,
} from "tamagui";

import { MAX_PASSAGE_LENGTH, passageLength, validatePassage } from "../../shared/validation";
import { createStory } from "../../client/api/api";
import { describeFailure } from "../../client/logic/messages";
import { nameIsSettled } from "../../client/logic/userName";
import { useNameEntry } from "../../client/hooks/useNameEntry";
import { wordmarkPlace } from "../../client/logic/storyLayout";
import { useHasWaited } from "../../client/hooks/useHasWaited";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useBlocksAnswered } from "../../client/hooks/useBlocks";
import { useMyStories } from "../../client/hooks/useMyStories";
import { useUserName } from "../../client/hooks/useUserName";
import { createKeptValue } from "../../client/services/keptValue";
import { otherOpeningAuthors } from "../../client/services/myStories";
import { onScreenReturn } from "../../client/services/screenReturn";
import { LengthLine } from "../domain-components/LengthLine";
import { NameField } from "../domain-components/NameField";
import { PassageField } from "../domain-components/PassageField";
import { ContactLink } from "../shell/ContactLink";
import { SignInStatus } from "../domain-components/SignInStatus";
import { MyStories } from "../domain-components/MyStories";
import { PageScroll } from "../shell/PageScroll";
import { useKeepAboveKeyboard } from "../shell/useKeepAboveKeyboard";
import { Wordmark } from "../shell/Wordmark";
import { landingHeadlineStyle, pageTitleStyle } from "../shell/textStyles";

/** How far the list's heading starts below the top of the wordmark. */
const LIST_BELOW_WORDMARK = 199;

/** How far down the page its reader was, for their way back from a story. */
const keptPlace = createKeptValue<number>();

/** `/`: pick a name, write the opening passage, get an invite link. */
export function Home() {
  const { isSignedIn } = useAccountSession();
  const hasStarted = useRef(false);

  // On iOS, coming back to this page from /sign-in through `dismissTo` leaves its scroll view
  // reporting and hit-testing the page about the header's height too high until something
  // scrolls it, so the first tap lands on nothing. A new scroll view on each change of sign-in
  // state starts the page at its true position, at the cost of a name or passage typed before
  // signing in.
  return (
    <PageScroll
      key={isSignedIn === true ? "signed-in" : "signed-out"}
      startAt={keptPlace.get() ?? 0}
      onScrollPosition={({ y }) => {
        if (!hasStarted.current) {
          keptPlace.keep(y);
        }
      }}
    >
      <HomePage
        onStarted={() => {
          // The new story is at the top of the list, so that is where the way back goes.
          hasStarted.current = true;
          keptPlace.drop();
        }}
      />
    </PageScroll>
  );
}

/** The page's content. It sits under `PageScroll` so the form can scroll the page clear of the keyboard. */
function HomePage({ onStarted }: { onStarted: () => void }) {
  const router = useRouter();
  const media = useMedia();
  const place = wordmarkPlace(useStoryLayout());
  const openingId = useId();
  const lengthLabelId = useId();
  const navigation = useNavigation();
  // The native stack keeps this page mounted under a story, so coming back shows what it held
  // when the story opened. Each of these reloads what the story may have changed.
  const onReturn = (listener: () => void): (() => void) => onScreenReturn(navigation, listener);
  const ownName = useUserName(onReturn);
  const { load: userName, reload: reloadUserName } = ownName;
  const { isSignedIn } = useAccountSession();
  const name = useNameEntry(ownName, isSignedIn === true);
  const [opening, setOpening] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { load: stories, reload, loadMore, moreStatus, refresh } = useMyStories(onReturn);
  const blocksKnown = useBlocksAnswered(
    stories.type === "loaded" ? otherOpeningAuthors(stories.stories) : null,
  );
  const form = useRef<TamaguiElement>(null);
  const { onTargetLayout, ...keyboardClearance } = useKeepAboveKeyboard(form);
  const hasStories = stories.type === "loaded" && stories.stories.length > 0;
  const storiesLoading = stories.type === "loading" || (stories.type === "loaded" && !blocksKnown);
  const answersIn = !storiesLoading && userName.type !== "loading";
  // The answers decide how much goes above the opening's field, and it must not move under someone who
  // has started to type. A form that may move is better than none, so it waits only so long. The store
  // apps keep the form up, as their tests and gestures expect.
  const hasWaited = useHasWaited();
  const [formShown, setFormShown] = useState(!isWeb || answersIn);
  if ((answersIn || hasWaited) && !formShown) {
    setFormShown(true);
  }
  const length = passageLength(opening);
  const tooLong = length > MAX_PASSAGE_LENGTH;
  const canSubmit = validatePassage(opening).ok && nameIsSettled(userName);

  const start = (): void => {
    const checkedOpening = validatePassage(opening);
    if (!checkedOpening.ok || submitting) {
      return;
    }
    const request = name.forRequest();
    if (request === null) {
      return;
    }

    setSubmitting(true);
    setError(null);
    void (async () => {
      const result = await createStory({ ...request, opening: checkedOpening.value });
      if (result.ok) {
        // The story page opens over this one. Left up, the keyboard would still be there, with this
        // page scrolled to the form, when the writer swipes back.
        Keyboard.dismiss();
        onStarted();
        router.push(`/${result.value.storyId}`);
        setSubmitting(false);
        setOpening("");
        return;
      }
      setSubmitting(false);
      if (!name.refused(result.failure)) {
        setError(describeFailure(result.failure));
      }
    })();
  };

  // Signing out changes who the browser is, and so whether it has a name.
  const reloadAfterSignOut = (): void => {
    reload();
    reloadUserName();
  };

  return (
    <XStack bg="background" grow={1} flexDirection="column md:row">
      <YStack
        flex="md:1.1"
        {...(isWeb ? { pl: place.left, pr: "5 md:16", pt: place.top } : { px: "5", pt: "5 md:12" })}
        pb="5 md:12"
      >
        <Wordmark />
        <SignInStatus onSignedOut={reloadAfterSignOut} />
        {storiesLoading && <LoadingStories />}
        {stories.type === "loaded" &&
          blocksKnown &&
          (stories.stories.length === 0 ? (
            <Pitch />
          ) : (
            <YStack mt="8 md:24">
              <MyStories
                stories={stories.stories}
                hasMore={stories.nextCursor !== null}
                moreStatus={moreStatus}
                refresh={refresh}
                onShowMore={loadMore}
              />
            </YStack>
          ))}
        {stories.type === "failed" && (
          <YStack role="alert" mt="8" gap="3" items="flex-start">
            <Paragraph>Couldn’t load your stories.</Paragraph>
            <Button size="xl" variant="outlined" onPress={reload}>
              Try again
            </Button>
          </YStack>
        )}
        <YStack mt="10 md:24">
          <ContactLink />
        </YStack>
      </YStack>
      <YStack
        flex="md:1"
        grow={1}
        theme="level2"
        bg="background"
        px="5 md:16"
        {...(isWeb && media.md
          ? // Level with the list beside it. Halfway down, it would move as the list came in.
            { pt: place.top + LIST_BELOW_WORDMARK, pb: "16", justify: "flex-start" }
          : { py: "10 md:16", justify: "center" })}
        items="center"
      >
        {formShown && (
          <Form onSubmit={start} maxW="narrow" w="100%">
            <YStack
              ref={form}
              gap="4"
              onLayout={(event) => {
                onTargetLayout(event, opening);
              }}
            >
              <H2 {...pageTitleStyle}>{hasStories ? "Start a new story" : "Start a story"}</H2>
              <NameField
                entry={name}
                onSubmit={start}
                submitting={submitting}
                signInHref="/sign-in"
                hasWaited={hasWaited}
              />
              <YStack gap="2">
                <Label htmlFor={openingId}>Opening passage</Label>
                <PassageField
                  id={openingId}
                  label="Opening passage"
                  value={opening}
                  onChange={setOpening}
                  describedBy={lengthLabelId}
                  invalid={tooLong}
                  {...keyboardClearance}
                />
              </YStack>
              <LengthLine length={length} labelId={lengthLabelId} />
              <Form.Trigger asChild>
                <Button
                  size="xl"
                  theme="brand"
                  disabled={!canSubmit}
                  aria-busy={submitting}
                  w="100% md:auto"
                  self="flex-end"
                >
                  {submitting ? "Starting…" : "Start the story"}
                </Button>
              </Form.Trigger>
              {error !== null && (
                <Paragraph role="alert" color="error">
                  {error}
                </Paragraph>
              )}
            </YStack>
          </Form>
        )}
      </YStack>
    </XStack>
  );
}

function LoadingStories() {
  const waited = useHasWaited();

  return (
    <YStack
      role="status"
      aria-label="Loading your stories"
      mt="8 md:24"
      items="flex-start"
      opacity={waited ? 1 : 0}
    >
      <Spinner color="primary" aria-label="Loading your stories" />
    </YStack>
  );
}

function Pitch() {
  const media = useMedia();

  return (
    <YStack mt="10 md:28">
      <YStack gap="5" items="flex-start">
        <H2 {...landingHeadlineStyle}>Write it together, one turn at a time.</H2>
        <Paragraph
          fontFamily="story"
          fontSize="lg md:xl"
          lineHeight="lg md:xl"
          color="muted"
          maxW="narrow"
        >
          One person starts a story. Everyone else adds a passage when it’s their turn.
        </Paragraph>
      </YStack>
      {media.md && <HowItWorks />}
    </YStack>
  );
}

function HowItWorks() {
  return (
    <YStack
      role="list"
      aria-label="How it works"
      mt="14"
      borderTopWidth={1}
      borderColor="border-color"
    >
      {HOW_IT_WORKS.map((step, index) => (
        <XStack
          key={step.name}
          role="listitem"
          gap="5"
          py="3.5"
          borderBottomWidth={1}
          borderColor="border-color"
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

const HOW_IT_WORKS = [
  { name: "Start", rest: "with an opening passage" },
  { name: "Invite", rest: "friends with a link" },
  { name: "Take turns,", rest: `up to ${MAX_PASSAGE_LENGTH.toString()} characters each` },
];
