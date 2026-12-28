import { useIsFocused, useNavigation } from "expo-router";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { TextInputInstance } from "react-native";
import { YStack, isWeb, type TamaguiElement } from "tamagui";

import { leaveStory, skipTurn } from "../../client/api/api";
import type { RevealedPassages } from "../../client/logic/blocks";
import type { OpenPanel } from "../../client/logic/pageCover";
import { ANSWERED_LATE, leaveOutcome, skipOutcome } from "../../client/logic/storyBoard";
import { storyDock, toolsInPage } from "../../client/logic/storyDock";
import { SUGGESTION_CONSENT_TITLE, suggestionsAnnouncement } from "../../client/logic/suggestions";
import {
  headline,
  isMyTurn,
  myUserId,
  turnAfterLeaving,
  turnAfterSkipping,
  turnHolder,
} from "../../client/logic/storyRules";
import { REPORT_SENT } from "../../client/logic/report";
import { roomBelow } from "../../client/logic/roomBelow";
import {
  MARGIN_GAP,
  MARGIN_WIDTH,
  RAIL_WIDTH,
  STORY_COLUMN,
  columnWidth,
  type StoryLayout,
  topRoomFor,
} from "../../client/logic/storyLayout";
import { useFontScale } from "../../client/hooks/useFontScale";
import { isolated } from "../../client/logic/turnSummary";
import { useBlocks } from "../../client/hooks/useBlocks";
import { useNow } from "../../client/hooks/useNow";
import { useReport } from "../../client/hooks/useReport";
import { usePageCover } from "../../client/hooks/usePageCover";
import { useIsKeyboardUp } from "../../client/hooks/useIsKeyboardUp";
import { useStore } from "../../client/hooks/useStore";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { useStoryReading, type PassagesOnScreen } from "../../client/hooks/useStoryReading";
import { useTermsOfService } from "../../client/hooks/useTermsOfService";
import { useSuggestions } from "../../client/hooks/useSuggestions";
import { useToast } from "../../client/hooks/useToast";
import { useWriting } from "../../client/hooks/useWriting";
import { useLatestCall } from "../../client/hooks/useLatestCall";
import { announce } from "../../client/platform/platformAnnounce";
import { updateThen } from "../../client/platform/platformCommit";
import {
  focusAtEnd,
  focusIsLostOrOn,
  focusById,
  focusByIdIfLost,
  focused,
  focusHeadingIn,
  focusHeadingInIfLost,
  focusIfLost,
  focusInPlace,
  focusSheetHeadingIfLost,
  focusStaysIn,
} from "../../client/platform/platformFocus";
import { keyboardHeight } from "../../client/platform/platformKeyboard";
import { pieceId } from "../../client/logic/pieceId";
import { createScrollKeys, passWheelOn } from "../../client/platform/platformScrollInput";
import { createTextPlaces } from "../../client/platform/platformTextPlaces";
import { invite } from "../../client/services/invite";
import type { ReportReason, PassageView, StoryView } from "../../shared/api";
import { usePageBarRoom } from "../shell/PageBar";
import { useScreenInsets } from "../shell/useScreenInsets";
import { PanelHeading } from "../shell/PanelHeading";
import { Toast } from "../shell/Toast";
import { AuthorBar } from "./AuthorBar";
import { Composer } from "./Composer";
import { LeaveDialog } from "./LeaveDialog";
import { SkipDialog } from "./SkipDialog";
import type { StoryActions } from "./StoryDetails";
import { StoryDock } from "./StoryDock";
import { AfterLastPassage } from "./AfterLastPassage";
import { StoryFrame } from "./StoryFrame";
import { ReportIntroOrError, ReportReasons } from "./ReportReasons";
import { StoryPanels, type ReportPanel } from "./StoryPanels";
import { StoryRail } from "./StoryRail";
import { StoryText } from "./StoryText";
import { TermsChangedMessage } from "./TermsChangedAction";
import { TermsOfServiceGate } from "./TermsOfServiceGate";
import { listedId } from "./WhoWroteWhat";
import { SuggestionConsent } from "./SuggestionConsent";
import { SUGGESTIONS_TOP_ID, SuggestionList } from "./SuggestionList";
import { TurnBar } from "./TurnBar";
import { BringBackWords, WritingNote } from "./WritingNotes";
import { WritingTools } from "./WritingTools";

interface StoryBoardProps {
  storyId: string;
  view: StoryView;
  /** True when the last reload failed; the story shown may be out of date. */
  refreshFailed: boolean;
  refetch: () => void;
  /**
   * Hears what to say when a question is answered after its page has gone. A store app's alert
   * belongs to the system: it stays up over the next page, and nothing can take it down.
   */
  onAnsweredLate: (notice: string) => void;
}

const CLOCK_TICK_MS = 10_000;
// Long enough for the page to be laid out again, and for a store app to say where the caret is.
const SETTLED_MS = 60;

export function StoryBoard({
  storyId,
  view,
  refreshFailed,
  refetch,
  onAnsweredLate,
}: StoryBoardProps) {
  const layout = useStoryLayout();
  const { kind } = layout;
  const wide = kind !== "phone";
  const desk = kind === "desk";
  const now = useNow(CLOCK_TICK_MS);
  const blocks = useBlocks();
  const keyboard = useStore(keyboardHeight);
  const keyboardUp = useIsKeyboardUp();
  const { top: topInset, bottom: bottomInset } = useScreenInsets();
  const textScale = useFontScale();
  const topRoom = topRoomFor(layout, usePageBarRoom(wide));
  const me = myUserId(view);
  const myTurn = isMyTurn(view);
  const holder = turnHolder(view);
  const headlineNow = headline(view, holder === null ? null : isolated(holder.displayName));

  const toast = useToast();
  const report = useReport(storyId);
  const addButtonId = useId();
  const terms = useTermsOfService(addButtonId);
  const refusalId = useId();
  const navigation = useNavigation();
  const suggestions = useSuggestions(storyId, myTurn, {
    onTurnLost: refetch,
    onAnswer: (answer) => {
      if (answer.type === "shown") {
        announce(suggestionsAnnouncement(answer.suggestions.length));
      } else if (answer.type === "consent") {
        announce(SUGGESTION_CONSENT_TITLE);
      }
      if (wide) {
        setTimeout(scroll.goToSuggestions, SETTLED_MS);
      }
    },
    onConsentNotSaved: (error) => {
      if (!isWeb) {
        // A browser reads an alert that appears. iOS does not.
        announce(error);
      }
    },
  });
  const suggesting = suggestions.state.type !== "idle";
  const cover = usePageCover({ layout, turnVersion: view.turn.version, suggesting });
  const focusRefused = useLatestCall(() => {
    const covered = cover.panel !== null || cover.question !== null || terms.asking;
    if (!covered && navigation.isFocused() && focusIsLostOrOn(addButtonId)) {
      focusAtEnd(field.current);
    }
  });
  const writing = useWriting({
    storyId,
    view,
    refetch,
    now,
    onTermsMissing: terms.ask,
    onTermsRefusedAgain: terms.refusedAgain,
    onTextRefused: focusRefused,
  });
  const add = terms.outdated ? undefined : writing.send;

  const [writerShown, setWriterShown] = useState<string | null>(null);
  const [pickedPassageId, setPickedPassageId] = useState<string | null>(null);
  // The author's menu takes focus from the field. The dock waits for it to close, or the menu would
  // move under the pointer that opened it, and letting go would choose "Block".
  const [menuOverField, setMenuOverField] = useState(false);
  const [writingHasFocus, setWritingHasFocus] = useState(false);
  const [revealed, setRevealed] = useState<RevealedPassages>(new Map());
  const [working, setWorking] = useState<StoryActions["working"]>(null);
  const [dockHeight, setDockHeight] = useState(0);
  const [places] = useState(createTextPlaces);

  const field = useRef<TextInputInstance>(null);
  const turnBarButton = useRef<TamaguiElement>(null);
  const railHeadline = useRef<TamaguiElement>(null);
  const whoWroteWhatButton = useRef<TamaguiElement>(null);
  const skipButton = useRef<TamaguiElement>(null);
  const leaveButton = useRef<TamaguiElement>(null);
  const writingArea = useRef<TamaguiElement>(null);
  const toolsInDock = useRef<TamaguiElement>(null);
  const suggestionsInPage = useRef<TamaguiElement>(null);
  // Asked for from the bar above a browser's keyboard, they reach the page only once it closes.
  const headingWanted = useRef(false);
  const suggestionReportStep = useRef<TamaguiElement>(null);
  const end = useRef<TamaguiElement>(null);
  const page = useRef<TamaguiElement>(null);
  const inviter = useRef<unknown>(null);
  const lengthLabelId = useId();

  const inPage = toolsInPage(kind, keyboardUp);
  const [toolsWereInPage, setToolsWereInPage] = useState(inPage);
  // A tool that leaves the page does not say that it lost focus.
  if (toolsWereInPage !== inPage) {
    // They are drawn again in the other place, and focus went with the old ones.
    setToolsWereInPage(inPage);
    setWritingHasFocus(false);
  } else if (writingHasFocus && !writing.composing) {
    setWritingHasFocus(false);
  }
  const idle = writing.idle && !suggesting && !menuOverField && !writingHasFocus;
  const picked = view.passages.find(({ id }) => id === pickedPassageId) ?? null;
  const inFront = useIsFocused();
  const unpick = (): void => {
    setMenuOverField(false);
    setPickedPassageId(null);
  };

  const reading = useStoryReading({
    storyId,
    view,
    layout,
    places,
    topRoom,
    topInset,
    coveredBelow: dockHeight + keyboard,
    keyboardUp,
    fieldFocused: writing.focused,
    toolsInPage: inPage,
    draftIsEmpty: writing.draft === "",
    headline: headlineNow,
    storyCovered: cover.coversStory || terms.asking,
    inFront,
    onOwnPassageAdded: unpick,
    focusEnd: () => {
      focusInPlace(end.current);
    },
  });
  const { scroll, arrivals } = reading;
  const { bodyRef, toolsRef, scroller } = scroll;
  const showSuggestionsUnlessWriting = useLatestCall(() => {
    if (!writing.focused) {
      scroll.goToSuggestions();
    }
  });
  const [suggestionsRef] = useState(() => (node: TamaguiElement | null) => {
    scroll.suggestionsRef(node);
    suggestionsInPage.current = node;
    if (node !== null && headingWanted.current) {
      headingWanted.current = false;
      focusHeadingInIfLost(node);
    }
    if (node === null) {
      // They also go with the turn, and take focus with them.
      setTimeout(() => {
        focusIfLost(() => railHeadline.current ?? turnBarButton.current);
      });
    }
  });
  const [pageRef] = useState(() => {
    const listenForKeys = createScrollKeys(scroller);

    return (node: TamaguiElement | null) => {
      page.current = node;
      listenForKeys(node);
    };
  });

  const dock = storyDock({
    layout: kind,
    keyboardUp,
    passagePicked: picked !== null,
    composing: writing.composing,
    fieldFocused: writing.focused || menuOverField || writingHasFocus,
    idle,
    // Until then every field is below the screen, and room for its button would move the opening place.
    fieldBelowScreen: scroll.fieldBelowScreen && (scroll.opened || !wide),
    arrived: arrivals.offScreen !== null,
    myTurn,
    hasDraft: writing.draft.trim() !== "",
    sendFailed: writing.error !== null || terms.outdated,
  });

  const pick = (passageId: string): void => {
    setPickedPassageId(passageId === pickedPassageId ? null : passageId);
    const passage = view.passages.find(({ id }) => id === passageId);
    if (writerShown !== null && passage !== undefined && passage.authorId !== writerShown) {
      setWriterShown(null);
    }
  };

  const listBesideStory = desk && layout.panel !== "over";

  const openPanel = (panel: Exclude<OpenPanel, "suggestions">): void => {
    if (!wide) {
      field.current?.blur();
    }
    unpick();
    setWriterShown(null);
    cover.open(panel);
  };

  const closePanel = (): void => {
    const opener = desk ? whoWroteWhatButton : turnBarButton;
    updateThen(
      () => {
        cover.close();
        suggestions.close();
      },
      () => {
        if (cover.panel === "suggestions") {
          focusAtEnd(field.current);
        } else {
          focusInPlace(opener.current);
        }
      },
    );
  };

  // The tools would go before a Tab from an empty field could reach them.
  const leaveWriting = (event: unknown): void => {
    const stays = focusStaysIn(event, [writingArea.current, toolsInDock.current]);
    // React may keep an update that changes nothing, and apply it over the reset while rendering.
    if (stays !== writingHasFocus) {
      setWritingHasFocus(stays);
    }
  };

  const write = (): void => {
    scroll.showBar();
    focusAtEnd(field.current);
  };

  const closeSuggestions = (): void => {
    updateThen(suggestions.close, () => {
      if (isWeb) {
        focusAtEnd(field.current);
      }
    });
  };

  const askForSuggestions = (): void => {
    field.current?.blur();
    // The sheet must be there first, as a phone's screen reader hears nothing from the page behind it.
    updateThen(suggestions.ask, () => {
      announce("Suggesting…");
      headingWanted.current = wide && suggestionsInPage.current === null;
      if (wide) {
        focusHeadingIn(suggestionsInPage.current);
      } else {
        // A sheet takes focus as it opens, but "Continue" and "Try again" go from one already open.
        focusSheetHeadingIfLost();
      }
    });
    if (wide) {
      setTimeout(scroll.goToSuggestions, SETTLED_MS);
    }
  };

  const suggestUnlessConsentSaving = (): void => {
    const { state } = suggestions;
    if (state.type !== "consent" || !state.saving) {
      askForSuggestions();
    }
  };

  const askAgain = useLatestCall(() => {
    if (page.current !== null) {
      askForSuggestions();
    }
  });

  const pickSuggestion = (text: string): void => {
    updateThen(
      () => {
        writing.pick(text);
        suggestions.close();
      },
      () => {
        focusAtEnd(field.current);
      },
    );
  };

  const openSuggestionReport = (suggestion: string, openerId: string): void => {
    suggestions.startReport(suggestion, openerId);
    if (wide) {
      setTimeout(scroll.goToSuggestions, SETTLED_MS);
    }
  };

  const backToSuggestions = (openerId: string): void => {
    updateThen(suggestions.stopReport, () => {
      focusById(openerId);
    });
  };

  const sendSuggestionReport = (reason: ReportReason): void => {
    const sent = suggestions.sendReport(reason);
    if (sent === null) {
      return;
    }

    void (async () => {
      const { open, refetch: outOfDate, error, suggestionText } = await sent;
      if (outOfDate) {
        refetch();
      }
      if (error === null) {
        updateThen(
          () => {
            const closedAnother = suggestions.remove(suggestionText);
            if ((open || closedAnother) && wide) {
              setTimeout(showSuggestionsUnlessWriting, SETTLED_MS);
            }
          },
          () => {
            focusByIdIfLost(SUGGESTIONS_TOP_ID);
          },
        );
        toast.show({ text: REPORT_SENT });
      } else if (!open || suggestionReportStep.current === null) {
        // The step that would have said it has gone.
        toast.show({ text: error });
      } else if (!isWeb) {
        // A browser reads an alert that appears. iOS does not.
        announce(error);
      }
    })();
  };

  const restoreWords = (): void => {
    updateThen(writing.restore, () => {
      focusAtEnd(field.current);
      scroll.followCaret(SETTLED_MS);
    });
  };

  const waitFor = async <T,>(asked: "skip" | "leave", request: Promise<T>): Promise<T> => {
    setWorking(asked);
    // The rail says it on its own button. Elsewhere that button has closed with the details.
    const answer = await (desk
      ? request
      : toast.showWhile(asked === "skip" ? "Skipping…" : "Leaving…", request));
    setWorking(null);

    return answer;
  };

  const skip = (): void => {
    if (cover.question?.type !== "skip") {
      return;
    }
    if (page.current === null) {
      onAnsweredLate(ANSWERED_LATE.skip);
      return;
    }

    const { turnVersion } = cover.question;
    cover.close();
    const next = turnAfterSkipping(view);
    void (async () => {
      const { notice } = skipOutcome(await waitFor("skip", skipTurn(storyId, turnVersion)));
      refetch();
      if (notice !== null) {
        toast.show({ text: notice });
      } else if (next !== null) {
        announce(
          next.id === view.me
            ? "Skipped. It’s your turn."
            : `Skipped. It’s ${isolated(next.displayName)}’s turn.`,
        );
        scroll.goToEnd();
        focusInPlace(desk ? railHeadline.current : turnBarButton.current);
      }
    })();
  };

  const leave = (): void => {
    if (page.current === null) {
      onAnsweredLate(ANSWERED_LATE.leave);
      return;
    }

    cover.close();
    void (async () => {
      const outcome = leaveOutcome(await waitFor("leave", leaveStory(storyId)));
      if (outcome.type === "left") {
        writing.discard();
        refetch();
        return;
      }

      toast.show({ text: outcome.error });
      if (outcome.refetch) {
        refetch();
      }
    })();
  };

  /** What takes focus after a question: off the desk, nothing if the panel it was asked from is back. */
  const askedFrom = (inRail: TamaguiElement | null): TamaguiElement | null => {
    if (desk) {
      return inRail;
    }

    return cover.panel === null ? turnBarButton.current : null;
  };

  const share = (): void => {
    inviter.current = focused();
    void (async () => {
      const message = await invite(storyId);
      if (message !== null) {
        toast.show(message);
      }
    })();
  };

  const openReport = ({ id }: PassageView, openerId: string): void => {
    if (!wide) {
      field.current?.blur();
    }
    report.start(id, openerId);
    cover.askToReport();
  };

  /** Back to what opened it, or to the passage if that has gone. */
  const closeReport = (openerId: string, passageId: string): void => {
    updateThen(
      () => {
        cover.closeReport();
        report.stop();
      },
      () => {
        // A panel gives focus back itself as it goes, which this must come after.
        setTimeout(() => {
          focusById(openerId);
          focusByIdIfLost(pieceId(passageId));
        });
      },
    );
  };

  const sendReport = (reason: ReportReason): void => {
    const sent = report.send(reason);
    if (sent === null) {
      return;
    }

    void (async () => {
      const { open, refetch: outOfDate, error, openerId, passageId } = await sent;
      if (outOfDate) {
        refetch();
      }
      if (error === null) {
        if (open) {
          closeReport(openerId, passageId);
        }
        toast.show({ text: REPORT_SENT });
      } else if (!open) {
        // The panel that would have said it has been closed.
        toast.show({ text: error });
      } else if (layout.largeText) {
        // The message is in the list, which stays where it is.
        announce(error);
      }
    })();
  };

  const reportPanel = (): ReportPanel | null => {
    const shown = report.report;
    if (!cover.reporting || shown === null || !inFront) {
      return null;
    }

    const passage = view.passages.find(({ id }) => id === shown.passageId);

    const gone = passage === undefined || passage.removed === true;

    return {
      intro: gone ? null : (
        <ReportIntroOrError
          intro={`Choosing a reason sends your report. ${isolated(passage.authorName)} isn’t told.`}
          error={shown.error}
        />
      ),
      content: <ReportReasons report={shown} gone={gone} onChoose={sendReport} />,
      gone,
      onClose: () => {
        closeReport(shown.openerId, shown.passageId);
      },
    };
  };

  /** The control pressed can go, and the passage's text and its stand-in are two elements. */
  const changeBlock = ({ id, authorId, authorName }: PassageView, placeId = pieceId(id)): void => {
    const keepFocus = (): void => {
      keepFocusAt(placeId, id);
    };
    const name = isolated(authorName);
    const action = blocks.blockIdFor(authorId) === null ? "block" : "unblock";
    updateThen(unpick, keepFocus);
    void (async () => {
      const change = await scroll.keepPlaceDuring(blocks.change(action, authorId), id);
      if (change.type === "failed") {
        toast.show({ text: change.error });
      } else if (change.type === "done" && action === "unblock") {
        toast.show({ text: `Unblocked ${name}.` });
      } else if (change.type === "done") {
        setRevealed(
          (shown) =>
            new Map(
              [...shown].filter(([passageId]) =>
                view.passages.some(
                  (passage) => passage.id === passageId && passage.authorId !== authorId,
                ),
              ),
            ),
        );
        toast.show({
          text: `Blocked ${name}. They aren’t told.`,
          undo: () => {
            void undoBlock(authorId, id, placeId);
          },
        });
      }
      updateThen(() => undefined, keepFocus);
    })();
  };

  const undoBlock = async (authorId: string, passageId: string, placeId: string): Promise<void> => {
    const change = await scroll.keepPlaceDuring(blocks.change("unblock", authorId), passageId);
    if (change.type === "failed") {
      toast.show({ text: change.error });
    } else if (change.type === "ignored") {
      // The list that would name the block did not load after it was made.
      toast.show({ text: "Couldn’t unblock. Try again." });
      blocks.tryAgain();
    }
    updateThen(
      () => undefined,
      () => {
        keepFocusAt(placeId, passageId);
      },
    );
  };

  const jumpTo = ({ id }: PassageView): void => {
    updateThen(
      () => {
        if (!listBesideStory) {
          cover.close();
        }
        setPickedPassageId(id);
      },
      () => {
        scroll.goToPassage(id, false);
        if (!listBesideStory) {
          focusById(pieceId(id));
        }
      },
    );
  };

  const goToStart = (): void => {
    if (desk) {
      scroll.goToStart();
      return;
    }

    const [first] = view.passages;
    updateThen(cover.close, () => {
      scroll.goToStart();
      if (first !== undefined) {
        focusById(pieceId(first.id));
      }
    });
  };

  const hideAgain = ({ places: placed, top, bottom }: PassagesOnScreen): void => {
    const gone = [...revealed.keys()].filter((id) => {
      const place = placed.get(id);

      return place !== undefined && (place.bottom < top || place.lineTop > bottom);
    });
    if (gone.length === 0) {
      return;
    }

    const above = gone.some((id) => (placed.get(id)?.bottom ?? 0) < top);
    const hide = (): void => {
      setRevealed(new Map([...revealed].filter(([id]) => !gone.includes(id))));
      if (pickedPassageId !== null && gone.includes(pickedPassageId)) {
        unpick();
      }
    };
    if (above) {
      scroll.withoutMoving(hide);
    } else {
      hide();
    }
  };

  const pressKey = (event: KeyboardEvent): void => {
    // A menu or a dialog is outside the page, but its key presses still reach here.
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) {
      return;
    }

    scroll.keyPressed();
    if (event.key === "Tab") {
      scroll.showBar();
    } else if (event.key === "Escape") {
      // The focus can still be on the page under a report's panel.
      if (cover.reporting && report.report !== null) {
        closeReport(report.report.openerId, report.report.passageId);
      } else if (suggestions.report !== null && (cover.panel === null || listBesideStory)) {
        backToSuggestions(suggestions.report.openerId);
      } else if (suggesting && listBesideStory) {
        closeSuggestions();
      } else if (cover.panel !== null) {
        closePanel();
      } else if (suggesting) {
        closeSuggestions();
      } else {
        unpick();
      }
    }
  };

  const actions = {
    working,
    onSkip: cover.askToSkip,
    onLeave: cover.askToLeave,
    onWhoWroteWhat: () => {
      if (desk && cover.panel === "who") {
        closePanel();
      } else {
        openPanel("who");
      }
    },
    onGoToStart: goToStart,
    onInvite: share,
  };

  const refusalUnderField = wide && inPage && writing.textRefused && writing.turnLost === null;
  const note = (
    <WritingNote
      writing={writing}
      refusalId={refusalId}
      inBar={!inPage}
      underField={refusalUnderField}
    />
  );
  const notes = (
    <>
      {!refusalUnderField && note}
      {terms.outdated && (
        <YStack pb={10}>
          <TermsChangedMessage />
        </YStack>
      )}
    </>
  );
  const bringBack = <BringBackWords writing={writing} onRestore={restoreWords} />;
  const tools = (
    <WritingTools
      writing={writing}
      idle={idle}
      layout={layout}
      place={inPage ? "page" : "bar"}
      lengthLabelId={lengthLabelId}
      notes={
        <>
          {notes}
          {bringBack}
        </>
      }
      suggesting={suggestions.state.type === "loading"}
      onSuggest={suggestUnlessConsentSaving}
      addButtonId={addButtonId}
      onAdd={add}
      onWrite={write}
    />
  );
  const suggestionList =
    suggestions.state.type === "consent" ? (
      <SuggestionConsent
        consent={suggestions.state}
        inSheet={!wide}
        largeText={layout.largeText}
        onContinue={() => {
          suggestions.agree(askAgain);
        }}
        onNotNow={wide ? closeSuggestions : closePanel}
      />
    ) : (
      <SuggestionList
        state={suggestions.state}
        draft={writing.draft}
        inSheet={!wide}
        onPick={pickSuggestion}
        onRetry={askForSuggestions}
        reporting={{
          report: suggestions.report,
          stepRef: suggestionReportStep,
          onOpen: openSuggestionReport,
          onBack: backToSuggestions,
          onChoose: sendSuggestionReport,
        }}
      />
    );
  const reported = suggestions.report;
  const sheetSuggestionReport =
    reported === null
      ? null
      : {
          report: reported,
          stepRef: suggestionReportStep,
          onBack: () => {
            backToSuggestions(reported.openerId);
          },
          onChoose: sendSuggestionReport,
        };
  const barAway = dock.type === "go" && scroll.barHidden;
  const coveredByDock = barAway ? 0 : dockHeight;
  const toastAbove = (covered: number): ReactNode => (
    <Toast
      message={toast.message}
      aboveOther={covered > 0}
      onUndo={toast.close}
      onClose={() => {
        updateThen(toast.close, () => {
          focusIfLost(() => inviter.current);
        });
      }}
    />
  );

  const shownReport = reportPanel();

  const board = (
    <YStack
      ref={pageRef}
      flex={1}
      position="relative"
      overflow="hidden"
      {...(isWeb && {
        onKeyDown: pressKey,
        onWheel: (event: unknown) => {
          passWheelOn(event, scroller);
        },
      })}
    >
      <Behind inert={desk && layout.panel === "over" && cover.panel === "who"}>
        <StoryFrame
          layout={layout}
          topRoom={topRoom}
          barHidden={scroll.barHidden}
          bar={
            <TurnBar
              view={view}
              now={now}
              layout={layout}
              isWeb={isWeb}
              buttonRef={turnBarButton}
              onPress={() => {
                // iPadOS also counts a press here as a tap at the top, which scrolls to the start.
                scroller.stay();
                openPanel("details");
              }}
            />
          }
          rail={
            <StoryRail
              view={view}
              now={now}
              blocks={blocks}
              offset={layout.sideRoom}
              whoWroteWhatOpen={cover.panel === "who"}
              headlineRef={railHeadline}
              whoWroteWhatRef={whoWroteWhatButton}
              skipRef={skipButton}
              leaveRef={leaveButton}
              {...actions}
            />
          }
          scroller={scroller}
          onScrollPosition={(position) => {
            hideAgain(reading.moved(position));
          }}
          onPressPage={picked === null ? undefined : unpick}
          shown={scroll.opened}
        >
          <YStack ref={bodyRef}>
            <StoryText
              passages={view.passages}
              firstNewPassageId={arrivals.firstNewPassageId}
              myUserId={me}
              wide={wide}
              marginBlank={desk && cover.panel === "who" && layout.panel === "instead"}
              places={places}
              blocks={blocks}
              pickedPassageId={pickedPassageId}
              onPick={pick}
              onUnpick={unpick}
              revealedPassages={revealed}
              onReveal={(passageId, blockId) => {
                updateThen(
                  () => {
                    setRevealed(new Map([...revealed, [passageId, blockId]]));
                  },
                  () => {
                    focusById(pieceId(passageId));
                  },
                );
              }}
              lit={{ passageIds: arrivals.fresh, flashCount: reading.flashCount }}
              onBlockChange={changeBlock}
              onReport={openReport}
              markRef={scroll.markRef}
              onStoreAppLinesPlaced={() => {
                scroll.linesPlaced();
                reading.placed();
              }}
              now={now}
              keepsFieldFocus={writing.focused}
            />
          </YStack>
          <YStack w="100%" {...(wide && { maxW: STORY_COLUMN })}>
            {writing.composing && (
              <Composer
                writing={writing}
                wide={wide}
                areaRef={writingArea}
                onAreaBlur={leaveWriting}
                fieldRef={field}
                placeRef={scroll.fieldRef}
                caretRef={scroll.caretRef}
                lengthLabelId={lengthLabelId}
                {...(writing.textRefused && writing.turnLost === null && { refusalId })}
                refusal={refusalUnderField && note}
                onFocus={() => {
                  writing.setFocused(true);
                  unpick();
                  scroll.showBar();
                  scroll.followCaret(SETTLED_MS);
                }}
                onBlur={() => {
                  writing.setFocused(false);
                  scroll.leaveCaret();
                }}
                onAdd={add ?? doNothing}
                offersParagraph={inPage && !idle}
                onCaretLine={scroll.caretLineAt}
                onType={() => {
                  unpick();
                  scroll.followCaret(0);
                }}
              >
                {inPage && (
                  <>
                    <YStack ref={toolsRef}>{tools}</YStack>
                    {suggesting && (
                      <YStack
                        ref={suggestionsRef}
                        mt={18}
                        pt={14}
                        borderTopWidth={1}
                        borderColor="border-color"
                      >
                        <PanelHeading
                          title="Suggestions"
                          closeLabel="Close suggestions"
                          onClose={closeSuggestions}
                        />
                        {suggestionList}
                      </YStack>
                    )}
                  </>
                )}
              </Composer>
            )}
            <AfterLastPassage
              view={view}
              outOfDate={refreshFailed}
              blocksFailed={
                blocks.status === "failed" && view.passages.some(({ authorId }) => authorId !== me)
              }
              composing={writing.composing}
              wide={wide}
              justAdded={arrivals.justAdded}
              endRef={end}
              onRefresh={refetch}
              onInvite={share}
            />
          </YStack>
          <YStack key={reading.placedKey} onLayout={reading.placed} />
          <YStack
            h={roomBelow({
              inPage,
              composing: writing.composing,
              wide,
              dock: dock.type,
              covered: dockHeight,
              keyboard,
              inset: bottomInset,
              textScale,
            })}
          />
        </StoryFrame>
        <StoryDock
          dock={dock}
          layout={layout}
          keyboardUp={keyboardUp}
          hidden={scroll.barHidden}
          arrivedText={arrivals.offScreen?.text ?? ""}
          authorBar={
            picked !== null && (
              <AuthorBar
                passage={picked}
                myUserId={me}
                blocks={blocks}
                now={now}
                onBlockChange={() => {
                  changeBlock(picked);
                }}
                onReport={(openerId) => {
                  openReport(picked, openerId);
                }}
                onMenuOpenChange={(open) => {
                  setMenuOverField(open && writing.focused);
                }}
                onClose={unpick}
              />
            )
          }
          writingTools={
            <YStack ref={toolsInDock} {...(isWeb && { onBlur: leaveWriting })}>
              {tools}
            </YStack>
          }
          onWrite={write}
          onGoToArrived={reading.goToArrived}
          onHeight={setDockHeight}
        />
      </Behind>
      <StoryPanels
        open={inFront ? cover.panel : null}
        layout={layout}
        view={view}
        now={now}
        blocks={blocks}
        myUserId={me}
        revealedPassages={revealed}
        pickedPassageId={pickedPassageId}
        writer={writerShown}
        onWriterChange={setWriterShown}
        suggestions={suggestionList}
        askingConsent={suggestions.state.type === "consent"}
        suggestionReport={sheetSuggestionReport}
        toast={toastAbove(0)}
        actions={actions}
        onBack={() => {
          cover.open("details");
        }}
        onClose={closePanel}
        opener={turnBarButton}
        onJump={jumpTo}
        onBlockChange={(passage) => {
          changeBlock(passage, listedId(passage.id));
        }}
        onReport={openReport}
        report={shownReport}
      />
      <SkipDialog
        open={cover.question?.type === "skip"}
        view={view}
        returnFocusTo={() => askedFrom(skipButton.current ?? railHeadline.current)}
        onSkip={skip}
        onCancel={cover.cancelQuestion}
      />
      <LeaveDialog
        open={cover.question?.type === "leave"}
        turnAfterLeaving={turnAfterLeaving(view)}
        hasDraft={writing.draft.trim() !== ""}
        returnFocusTo={() => askedFrom(leaveButton.current)}
        onLeave={leave}
        onCancel={cover.cancelQuestion}
      />
      {/* The report panel holds the message itself. */}
      {shownReport === null && (cover.panel === null || desk) && (
        <ToastPlace
          layout={layout}
          listOpen={cover.panel === "who"}
          above={coveredByDock + keyboard}
        >
          {toastAbove(coveredByDock + keyboard)}
        </ToastPlace>
      )}
    </YStack>
  );

  return (
    <TermsOfServiceGate terms={terms} action="passage" onAgreed={writing.sendAgreed}>
      {board}
    </TermsOfServiceGate>
  );
}

/** Holds a message at the bottom of the story's column, above the dock and the keyboard. */
function ToastPlace({
  layout,
  listOpen,
  above,
  children,
}: {
  layout: StoryLayout;
  listOpen: boolean;
  above: number;
  children: ReactNode;
}) {
  const desk = layout.kind === "desk";
  const besideList = listOpen && layout.panel === "over";
  const right = besideList ? columnWidth(layout.panel) : layout.sideRoom;

  return (
    <YStack
      position="absolute"
      b={above}
      l={desk ? RAIL_WIDTH + layout.sideRoom : 0}
      r={desk ? right : 0}
      // Over the scrim that a list lying over the page draws.
      z={30}
      pointerEvents="box-none"
    >
      <YStack
        w="100%"
        self="center"
        pointerEvents="box-none"
        // Centred on the words of the story, which have the names beside them.
        {...(desk &&
          !besideList && {
            maxW: STORY_COLUMN + MARGIN_GAP + MARGIN_WIDTH,
            pr: MARGIN_GAP + MARGIN_WIDTH,
          })}
      >
        {children}
      </YStack>
    </YStack>
  );
}

/** The page under a desk's list of passages, where that list lies over it. */
function Behind({ inert, children }: { inert: boolean; children: ReactNode }) {
  return isWeb ? (
    // A box, not `display: contents`: Tamagui measures what is inside against its parent's size.
    <YStack flex={1} {...{ inert }}>
      {children}
    </YStack>
  ) : (
    children
  );
}

function doNothing(): void {}

/** The list may have closed over the page, or opened over it, since the place was noted. */
function keepFocusAt(placeId: string, passageId: string): void {
  for (const id of [placeId, listedId(passageId), pieceId(passageId)]) {
    focusByIdIfLost(id);
  }
}
