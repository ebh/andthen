import { useRouter } from "expo-router";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import type { TextInputInstance } from "react-native";
import { Button, Paragraph, type TamaguiElement, XStack, YStack, useMedia } from "tamagui";

import { createPassage, leaveStory, skipTurn } from "../../client/api/api";
import { inviteLinkUrl } from "../../client/logic/inviteLink";
import { setLeftStoryNote } from "../../client/logic/leftStoryNote";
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
} from "../../client/logic/storyBoard";
import {
  composerBelowScreen,
  showWriteButton as writeButtonShowing,
  type ScrollPosition,
} from "../../client/logic/writeButton";
import {
  isMyTurn,
  myUserId,
  turnAfterLeaving,
  turnHolder,
  turnPassedLine,
} from "../../client/logic/storyRules";
import { useNow } from "../../client/hooks/useNow";
import { passageLength, validatePassage } from "../../shared/validation";
import { useStoryLive } from "../../client/hooks/useStoryLive";
import type { StoryView } from "../../shared/api";
import { AddBar } from "./AddBar";
import { Composer } from "./Composer";
import { InviteLink } from "./InviteLink";
import { LeaveDialog } from "./LeaveDialog";
import { PageScroll } from "../shell/PageScroll";
import { SettingsButton } from "../shell/SettingsButton";
import { SettingsSheet } from "./SettingsSheet";
import { StorySheet } from "./StorySheet";
import { StoryText } from "./StoryText";
import { SuggestButton, useSuggestions } from "./Suggestions";
import { SuggestionsSheet } from "./SuggestionsSheet";
import { WriteButton } from "./WriteButton";
import { WritersRow } from "./WritersRow";
import { Wordmark } from "../shell/Wordmark";
import { YourStoriesLink } from "./YourStoriesLink";

interface StoryBoardProps {
  storyId: string;
  view: StoryView;
  /** True when the last reload failed; the story shown may be out of date. */
  refreshFailed: boolean;
  refetch: () => void;
}

interface YourTurnProps {
  draft: string;
  onEdit: (text: string) => void;
  onSubmit: () => void;
  replacedDraft: string | null;
  onUndo: () => void;
  sendError: string | null;
  fieldRef: RefObject<TextInputInstance | null>;
  lengthLabelId: string;
  addBarHeight: number;
}

const CLOCK_TICK_MS = 10_000;
const REFRESH_FAILED = "Couldn’t refresh the story. What you see may be out of date.";

/** A joined participant's page: the writers' row above the story, and the story sheet behind it. */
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
  const [sheetOpen, setSheetOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [showAuthors, setShowAuthors] = useState(false);
  const [writeButtonShown, setWriteButtonShown] = useState(false);
  const scrollPosition = useRef<ScrollPosition>({ y: 0, viewportHeight: 0, contentHeight: 0 });
  const composerHeight = useRef(0);

  const field = useRef<TextInputInstance>(null);
  const lengthLabelId = useId();
  const suggestions = useSuggestions(storyId, refetch);
  const [addBarHeight, setAddBarHeight] = useState(0);
  const myTurn = isMyTurn(view);
  // A turn that ends while the writer types never hides what they wrote: the field stays until it holds no text.
  // Not while the passage is being sent: the story may show the turn moved on before the send's answer clears the draft.
  const composerShown = myTurn || (draft.trim() !== "" && !sending);
  const passageReady = myTurn && validatePassage(draft).ok;
  const showWriteButton = writeButtonShowing({
    wide: media.md,
    composerBelowScreen: writeButtonShown,
    draft,
  });
  const writersRowButton = useRef<TamaguiElement>(null);
  const settingsButton = useRef<TamaguiElement>(null);
  const returnFocusTo = useRef<RefObject<TamaguiElement | null> | null>(null);
  const focusFieldAfterSheet = useRef(false);
  const suggestButton = useRef<TamaguiElement>(null);

  // Focus goes back to what opened the sheet or dialog once it has gone and the page is no longer inert.
  useEffect(() => {
    if (
      !sheetOpen &&
      !leaveOpen &&
      !settingsOpen &&
      !suggestionsOpen &&
      returnFocusTo.current !== null
    ) {
      returnFocusTo.current.current?.focus();
      returnFocusTo.current = null;
    }
    // A picked suggestion sends the writer back to their passage, once the page is no longer inert.
    if (!suggestionsOpen && focusFieldAfterSheet.current) {
      focusFieldAfterSheet.current = false;
      field.current?.focus();
    }
  }, [sheetOpen, leaveOpen, settingsOpen, suggestionsOpen]);

  // The sheet goes with the turn; adjusting state while rendering skips a frame showing it. Every
  // press of "Suggest" asks afresh, so suggestions from an earlier turn are never shown.
  const { reset: resetSuggestions } = suggestions;
  useEffect(() => {
    if (!myTurn) {
      resetSuggestions();
    }
  }, [myTurn, resetSuggestions]);
  if (!myTurn && suggestionsOpen) {
    setSuggestionsOpen(false);
  }

  // Only the answer is state, so scrolling re-renders the page when the button appears or goes, not on every event.
  const updateWriteButton = (): void => {
    setWriteButtonShown(
      composerBelowScreen(scrollPosition.current, composerHeight.current + addBarHeight),
    );
  };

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

  const alone = view.turn.holderId === null;
  const inviteLink = <InviteLink url={inviteLinkUrl(storyId)} />;
  const leaveButton = (
    <Button
      size="xl"
      variant="quiet"
      onPress={() => {
        setLeaveError(null);
        setSheetOpen(false);
        setLeaveOpen(true);
      }}
    >
      Leave story
    </Button>
  );
  const main = (
    <YStack gap="8" items="stretch">
      <YStack gap="2">
        <Paragraph role="alert" minH="6" color="error">
          {[
            noticeAt("page"),
            sheetOpen ? null : noticeAt("skip"),
            leaveError,
            refreshFailed ? REFRESH_FAILED : null,
          ]
            .filter((text) => text !== null)
            .join(" ")}
        </Paragraph>
        <Paragraph role="status" minH="6" color="muted">
          {leaving ? "Leaving…" : ""}
        </Paragraph>
        {refreshFailed && (
          <Button size="xl" variant="outlined" self="flex-start" onPress={refetch}>
            Try again
          </Button>
        )}
        <StoryText passages={view.passages} myUserId={myUserId(view)} showAuthors={showAuthors} />
      </YStack>
      {composerShown && (
        <YStack
          onLayout={(event) => {
            composerHeight.current = event.nativeEvent.layout.height;
            updateWriteButton();
          }}
        >
          <YourTurn
            draft={draft}
            onEdit={edit}
            onSubmit={() => {
              if (passageReady && !sending) {
                send();
              }
            }}
            replacedDraft={replacedDraft}
            onUndo={() => {
              setDraftState(undoSuggestion);
            }}
            sendError={noticeAt("composer")}
            fieldRef={field}
            lengthLabelId={lengthLabelId}
            addBarHeight={addBarHeight}
          />
        </YStack>
      )}
      {alone && (
        <YStack gap="4" items="flex-start">
          <Paragraph>
            Nobody else has joined yet. Send them the invite link; the first person to join gets the
            next turn.
          </Paragraph>
          {inviteLink}
        </YStack>
      )}
    </YStack>
  );

  return (
    <>
      <PageScroll
        onScrollPosition={(position) => {
          scrollPosition.current = position;
          updateWriteButton();
        }}
      >
        <YStack bg="background" grow={1}>
          <YStack p="5" gap="6" items="center">
            <YStack w="100%" maxW="story" gap="6">
              <XStack w="100%" justify="space-between" items="center">
                <Wordmark />
                <XStack items="center" gap="3">
                  <YourStoriesLink />
                  {!media.md && (
                    <SettingsButton
                      buttonRef={settingsButton}
                      onPress={() => {
                        setSettingsOpen(true);
                      }}
                    />
                  )}
                </XStack>
              </XStack>
              <WritersRow
                view={view}
                now={now}
                buttonRef={writersRowButton}
                onOpenSheet={() => {
                  setSheetOpen(true);
                }}
              />
              {main}
              {/* Room under the story for the floating bar, so the end of the page is never behind it. */}
              {composerShown && <YStack h={addBarHeight} />}
            </YStack>
          </YStack>
        </YStack>
        <LeaveDialog
          open={leaveOpen}
          onOpenChange={(open) => {
            returnFocusTo.current = open ? null : writersRowButton;
            setLeaveOpen(open);
          }}
          turnAfterLeaving={turnAfterLeaving(view)}
          onConfirm={confirmLeave}
        />
        {sheetOpen && (
          <StorySheet
            onClose={() => {
              returnFocusTo.current = writersRowButton;
              setSheetOpen(false);
            }}
            view={view}
            now={now}
            skipping={skipping}
            skipError={noticeAt("skip")}
            onSkip={skip}
            footer={
              <YStack gap="4" items="flex-start" w="100%">
                {!alone && inviteLink}
                {leaveButton}
              </YStack>
            }
          />
        )}
        {suggestionsOpen && (
          <SuggestionsSheet
            state={suggestions.state}
            onPick={(text) => {
              setDraftState((state) => applySuggestion(state, text));
              focusFieldAfterSheet.current = true;
              setSuggestionsOpen(false);
            }}
            onClose={() => {
              returnFocusTo.current = suggestButton;
              setSuggestionsOpen(false);
            }}
          />
        )}
        {settingsOpen && (
          <SettingsSheet
            onClose={() => {
              returnFocusTo.current = settingsButton;
              setSettingsOpen(false);
            }}
            showAuthors={showAuthors}
            onShowAuthorsChange={setShowAuthors}
          />
        )}
      </PageScroll>
      {composerShown && !showWriteButton && (
        <AddBar
          length={passageLength(draft)}
          lengthLabelId={lengthLabelId}
          ready={passageReady}
          turnPassed={myTurn ? null : turnPassedLine(turnHolder(view)?.displayName ?? null)}
          adding={sending}
          onAdd={send}
          newParagraph={{ checked: startsParagraph, onChange: setStartsParagraph }}
          extraAction={
            myTurn && (
              <SuggestButton
                loading={suggestions.state.type === "loading"}
                buttonRef={suggestButton}
                onPress={() => {
                  suggestions.ask();
                  setSuggestionsOpen(true);
                }}
              />
            )
          }
          onHeight={setAddBarHeight}
        />
      )}
      {isMyTurn(view) && !media.md && (
        <WriteButton
          visible={showWriteButton}
          onPress={() => {
            field.current?.focus();
          }}
        />
      )}
    </>
  );
}

// The end of the story while it is the reader's turn: the field and the undo line.
// The length line and buttons are `AddBar`, which floats above the keyboard.
function YourTurn(props: YourTurnProps) {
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
        fieldRef={props.fieldRef}
        lengthLabelId={props.lengthLabelId}
        addBarHeight={props.addBarHeight}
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
    </YStack>
  );
}
