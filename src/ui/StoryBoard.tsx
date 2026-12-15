import { useRouter } from "expo-router";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import type { TextInputInstance } from "react-native";
import { Button, Paragraph, XStack, YStack, useMedia } from "tamagui";

import { createPassage, leaveStory, skipTurn } from "../client/api";
import { inviteLinkUrl } from "../client/inviteLink";
import { setLeftStoryNote } from "../client/leftStoryNote";
import {
  applySuggestion,
  editDraft,
  leaveOutcome,
  sendOutcome,
  shownNotice,
  skipOutcome,
  undoSuggestion,
  type DraftState,
  type NoticePlace,
  type RaisedNotice,
} from "../client/storyBoard";
import { isMyTurn, myUserId, turnAfterLeaving } from "../client/storyRules";
import { useNow } from "../client/useNow";
import { useStoryLive } from "../client/useStoryLive";
import type { StoryView } from "../shared/api";
import { Composer } from "./Composer";
import { ContactLink } from "./ContactLink";
import { InstallButton } from "./InstallButton";
import { InviteLink } from "./InviteLink";
import { LeaveDialog } from "./LeaveDialog";
import { PageScroll } from "./PageScroll";
import { StoryText } from "./StoryText";
import { SuggestButton, SuggestionList, useSuggestions } from "./Suggestions";
import { TurnAlertsSwitch } from "./TurnAlertsSwitch";
import { TurnBanner } from "./TurnBanner";
import { TurnOrder } from "./TurnOrder";
import { Wordmark } from "./Wordmark";
import { YourStoriesLink } from "./YourStoriesLink";

interface StoryBoardProps {
  storyId: string;
  view: StoryView;
  /** True when the last reload failed; the story shown may be out of date. */
  refreshFailed: boolean;
  refetch: () => void;
}

interface YourTurnProps {
  storyId: string;
  draft: string;
  onEdit: (text: string) => void;
  onSubmit: () => void;
  sending: boolean;
  startsParagraph: boolean;
  onStartsParagraphChange: (startsParagraph: boolean) => void;
  replacedDraft: string | null;
  onUndo: () => void;
  onUseSuggestion: (text: string) => void;
  onTurnLost: () => void;
  sendError: string | null;
  fieldRef: RefObject<TextInputInstance | null>;
}

const CLOCK_TICK_MS = 10_000;
const REFRESH_FAILED = "Couldn’t refresh the story. What you see may be out of date.";

/** A joined participant's page: the rail beside the story, with the invite link last. */
export function StoryBoard({ storyId, view, refreshFailed, refetch }: StoryBoardProps) {
  useStoryLive({ storyId, endsAt: view.turn.endsAt, refetch });
  const media = useMedia();
  const router = useRouter();
  const now = useNow(CLOCK_TICK_MS);
  const [{ draft, replacedDraft }, setDraftState] = useState<DraftState>(editDraft(""));
  const [startsParagraph, setStartsParagraph] = useState(false);
  const [raised, setRaised] = useState<RaisedNotice | null>(null);
  const shown = shownNotice(raised, view.turn.version);
  const noticeAt = (place: NoticePlace): string | null => (raised?.place === place ? shown : null);
  const [sending, setSending] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  const field = useRef<TextInputInstance>(null);

  const raise = (text: string, place: NoticePlace): void => {
    setRaised({ text, place, turnVersion: view.turn.version });
  };

  const edit = (text: string): void => {
    setDraftState(editDraft(text));
  };

  const send = (): void => {
    setSending(true);
    setRaised(null);
    void (async () => {
      const result = await createPassage(storyId, {
        text: draft,
        turnVersion: view.turn.version,
        startsParagraph,
      });
      setSending(false);
      const outcome = sendOutcome(result);
      if (outcome.type === "sent") {
        edit("");
        setStartsParagraph(false);
        refetch();
        return;
      }
      if (outcome.refetch) {
        refetch();
      }
      // A failure that reloads the story takes the composer away, so only the page can say it.
      raise(outcome.notice, outcome.refetch ? "page" : "composer");
    })();
  };

  const skip = (): void => {
    setSkipping(true);
    setRaised(null);
    void (async () => {
      const result = await skipTurn(storyId, view.turn.version);
      setSkipping(false);
      refetch();
      const { notice: skipNotice } = skipOutcome(result);
      if (skipNotice !== null) {
        raise(skipNotice, "skip");
      }
    })();
  };

  const confirmLeave = (): void => {
    if (leaving) {
      return;
    }

    setLeaving(true);
    setLeaveError(null);
    void (async () => {
      const result = await leaveStory(storyId);
      const outcome = leaveOutcome(result);
      if (outcome.type === "left") {
        setLeftStoryNote();
        router.dismissTo("/");
        return;
      }
      setLeaving(false);
      if (outcome.refetch) {
        refetch();
      }
      setLeaveError(outcome.error);
    })();
  };

  const invite = (
    <YStack gap="4" items="flex-start" w="100%">
      <InviteLink url={inviteLinkUrl(storyId)} />
      <LeaveDialog
        turnAfterLeaving={turnAfterLeaving(view)}
        leaving={leaving}
        error={leaveError}
        onOpen={() => {
          setLeaveError(null);
        }}
        onConfirm={confirmLeave}
      />
    </YStack>
  );
  const brand = (
    <YStack gap="1" items="flex-start">
      <Wordmark />
      <YourStoriesLink />
    </YStack>
  );
  const settings = (
    <YStack gap="4" items="flex-start">
      <TurnAlertsSwitch />
      <InstallButton />
      <ContactLink />
    </YStack>
  );
  const turnBanner = (turnOrder?: ReactNode) => (
    <TurnBanner
      view={view}
      now={now}
      skipping={skipping}
      skipError={noticeAt("skip")}
      onSkip={skip}
      turnOrder={turnOrder}
    />
  );
  const main = (
    <YStack gap="8" items="stretch">
      <YStack gap="2">
        <Paragraph role="alert" minH="6" color="error">
          {[noticeAt("page"), refreshFailed ? REFRESH_FAILED : null]
            .filter((text) => text !== null)
            .join(" ")}
        </Paragraph>
        {refreshFailed && (
          <Button size="xl" variant="outlined" self="flex-start" onPress={refetch}>
            Try again
          </Button>
        )}
        <StoryText passages={view.passages} myUserId={myUserId(view)} />
      </YStack>
      {isMyTurn(view) && (
        <YourTurn
          storyId={storyId}
          draft={draft}
          onEdit={edit}
          onSubmit={send}
          sending={sending}
          startsParagraph={startsParagraph}
          onStartsParagraphChange={setStartsParagraph}
          replacedDraft={replacedDraft}
          onUndo={() => {
            setDraftState(undoSuggestion);
          }}
          onUseSuggestion={(text) => {
            setDraftState((state) => applySuggestion(state, text));
          }}
          onTurnLost={refetch}
          sendError={noticeAt("composer")}
          fieldRef={field}
        />
      )}
      {view.turn.holderId === null && (
        <Paragraph>
          Nobody else has joined yet. Send them the invite link; the first person to join gets the
          next turn.
        </Paragraph>
      )}
    </YStack>
  );

  if (media.md) {
    return (
      <PageScroll>
        <XStack bg="background" grow={1}>
          <YStack
            w="80"
            p="8"
            justify="space-between"
            borderRightWidth={1}
            borderColor="border-color"
          >
            <YStack gap="14" items="flex-start">
              {brand}
              <YStack gap="4" items="flex-start">
                {turnBanner(<TurnOrder view={view} />)}
                {settings}
              </YStack>
            </YStack>
            {invite}
          </YStack>
          <YStack flex={1} px="16" py="14">
            <YStack maxW="story" w="100%">
              {main}
            </YStack>
          </YStack>
        </XStack>
      </PageScroll>
    );
  }

  return (
    <PageScroll>
      <YStack bg="background" grow={1}>
        <YStack p="5" gap="4" items="flex-start" borderBottomWidth={1} borderColor="border-color">
          <XStack w="100%" justify="space-between" items="center">
            <Wordmark />
            <YourStoriesLink />
          </XStack>
          {turnBanner()}
          {isMyTurn(view) && (
            <Button
              size="xl"
              variant="outlined"
              onPress={() => {
                field.current?.focus();
              }}
            >
              Write your passage
            </Button>
          )}
        </YStack>
        <YStack p="5">{main}</YStack>
        <YStack p="5" gap="4" items="flex-start" borderTopWidth={1} borderColor="border-color">
          <TurnOrder view={view} />
          {settings}
        </YStack>
        <YStack p="5">{invite}</YStack>
      </YStack>
    </PageScroll>
  );
}

// Mounted only while it is the reader's turn, so suggestions asked for in one turn are gone by the next.
function YourTurn(props: YourTurnProps) {
  const suggestions = useSuggestions(props.storyId, props.onTurnLost);
  const chooseSuggestion = (text: string): void => {
    props.onUseSuggestion(text);
    props.fieldRef.current?.focus();
  };

  const undo = (): void => {
    props.onUndo();
    props.fieldRef.current?.focus();
  };

  return (
    <YStack gap="4">
      <Composer
        label="Your passage"
        value={props.draft}
        onChange={props.onEdit}
        onSubmit={props.onSubmit}
        submitting={props.sending}
        submitLabel="Add to the story"
        fieldRef={props.fieldRef}
        newParagraph={{ checked: props.startsParagraph, onChange: props.onStartsParagraphChange }}
        extraAction={<SuggestButton control={suggestions} />}
        error={props.sendError}
      />
      {props.replacedDraft !== null && (
        <XStack items="center" gap="2">
          <Paragraph>Your draft was replaced by the suggestion.</Paragraph>
          <Button size="xl" variant="outlined" onPress={undo}>
            Undo
          </Button>
        </XStack>
      )}
      <SuggestionList control={suggestions} onUse={chooseSuggestion} />
    </YStack>
  );
}
