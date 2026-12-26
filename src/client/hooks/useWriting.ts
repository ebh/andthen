import { useState } from "react";

import { createPassage } from "../api/api";
import { lengthAnnouncement } from "../logic/passageLength";
import {
  applySuggestion,
  editDraft,
  sendOutcome,
  turnLostLine,
  undoSuggestion,
  type DraftState,
  type SendOutcome,
} from "../logic/storyBoard";
import { isMyTurn } from "../logic/storyRules";
import { lacksLegalDocumentAcceptance } from "../logic/termsOfService";
import { announce } from "../platform/platformAnnounce";
import { updateThen } from "../platform/platformCommit";
import { tellPassageAdded } from "../services/addedPassages";
import { drafts, EMPTY_DRAFT, wasAdded } from "../services/drafts";
import { lastReadPassage } from "../services/lastReadPassage";
import { STORY_WAIT_LIMIT_MS, resultWithin } from "../services/requestLimit";
import { currentSession } from "../services/sessionToken";
import type { StoryView } from "../../shared/api";
import { useLatestCall } from "./useLatestCall";
import { useStore } from "./useStore";
import { MAX_PASSAGE_LENGTH, passageLength, validatePassage } from "../../shared/validation";

export interface Writing {
  draft: string;
  length: number;
  startsParagraph: boolean;
  hasReplacedDraft: boolean;
  suggestionUnchanged: boolean;
  sending: boolean;
  error: string | null;
  /** Whether `error` is the content filter's refusal of what was written. */
  textRefused: boolean;
  turnLost: string | null;
  focused: boolean;
  composing: boolean;
  idle: boolean;
  ready: boolean;
  myTurn: boolean;
  edit: (text: string) => void;
  setStartsParagraph: (starts: boolean) => void;
  setFocused: (focused: boolean) => void;
  send: () => void;
  /** The same again, after the terms of service were accepted. */
  sendAgreed: () => void;
  pick: (suggestion: string) => void;
  restore: () => void;
  discard: () => void;
}

/** A failure to add a passage. `turnVersion` is null when the turn had moved on already. */
interface SendError {
  notice: string;
  turnVersion: number | null;
  refusesText: boolean;
}

interface WritingStory {
  storyId: string;
  view: StoryView;
  refetch: () => void;
  now: number;
  /** Called when the write is refused for a legal document acceptance that may be given now. */
  onTermsMissing: () => void;
  /** Called when a write is refused for one even though it has just been given. */
  onTermsRefusedAgain: () => void;
  /** Called once the page shows that what was written was refused. */
  onTextRefused: () => void;
}

export function useWriting(story: WritingStory): Writing {
  const { storyId, view, refetch, now, onTermsMissing, onTermsRefusedAgain } = story;
  const { onTextRefused } = story;
  const myTurn = isMyTurn(view);
  const [kept] = useState(() => drafts.read(view.me));
  const [{ draft, replacedDraft }, setDraftState] = useState<DraftState>({
    draft: kept.text,
    replacedDraft: kept.replacedDraft ?? null,
  });
  const [picked, setPicked] = useState<string | null>(null);
  const [startsParagraph, setStartsParagraph] = useState(kept.startsParagraph);
  const [sentAfter, setSentAfter] = useState(kept.sentAfter);
  const [focused, setFocused] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentPassageId, setSentPassageId] = useState<string | null>(null);
  const [error, setError] = useState<SendError | null>(null);
  const [turnLost, setTurnLost] = useState<string | null>(null);
  const [viewSeen, setViewSeen] = useState(view);
  const changesElsewhere = useStore(drafts.changesElsewhere);
  const [changesSeen, setChangesSeen] = useState(changesElsewhere);
  const hasDraft = draft.trim() !== "";
  const length = passageLength(draft);

  if (viewSeen !== view) {
    setViewSeen(view);
    if (viewSeen.turn.holderId === view.me && !myTurn && hasDraft && !sending) {
      setTurnLost(turnLostLine(viewSeen.turn.endsAt, now));
    }
  }
  if (error !== null && !(myTurn && [null, view.turn.version].includes(error.turnVersion))) {
    setError(null);
  }
  if (myTurn && turnLost !== null) {
    setTurnLost(null);
  }
  const sent = sentPassageId !== null && view.passages.some(({ id }) => id === sentPassageId);
  if (sent || (!sending && wasAdded({ text: draft, startsParagraph, sentAfter }, view, viewSeen))) {
    const stored = drafts.read(view.me);
    // Another tab may have saved other words since these were sent.
    const next = stored.text === draft ? EMPTY_DRAFT : stored;
    setSentPassageId(null);
    setSentAfter(next.sentAfter);
    setSending(false);
    setDraftState({ draft: next.text, replacedDraft: next.replacedDraft ?? null });
    setStartsParagraph(next.startsParagraph);
    if (next.text === "") {
      setFocused(false);
    }
    setTurnLost(null);
    setError(null);
  }
  if (changesElsewhere !== changesSeen) {
    setChangesSeen(changesElsewhere);
    const changed = drafts.read(view.me);
    if (!sending || changed.text === "") {
      setDraftState({ draft: changed.text, replacedDraft: changed.replacedDraft ?? null });
      setStartsParagraph(changed.startsParagraph);
      setSentAfter(changed.sentAfter);
      if (error?.refusesText === true && changed.text !== draft) {
        setError(null);
      }
    }
  }

  const composing = myTurn || (hasDraft && !sending) || (turnLost !== null && focused);
  const tellPageOfRefusal = useLatestCall(() => {
    if (error?.refusesText === true) {
      onTextRefused();
    }
  });

  // A field that leaves the page does not say that it lost focus.
  if (focused && !composing) {
    setFocused(false);
  }

  // Words sent are still words: a change would be kept as a draft after the story has them.
  const change = (next: DraftState, starts = startsParagraph): void => {
    if (sending) {
      return;
    }

    // Changed words are not the ones that were sent.
    const stillSent = next.draft.trim() === draft.trim() ? sentAfter : null;
    setDraftState(next);
    setStartsParagraph(starts);
    setSentAfter(stillSent);
    setError((shown) => (shown?.refusesText === true && next.draft === draft ? shown : null));
    drafts.save(view.me, {
      text: next.draft,
      startsParagraph: starts,
      sentAfter: stillSent,
      replacedDraft: next.replacedDraft,
    });
  };

  const sendDraft = (agreed: boolean): void => {
    if (sending || !myTurn) {
      return;
    }
    if (!validatePassage(draft).ok) {
      if (length > MAX_PASSAGE_LENGTH) {
        announce(`Too long to add. ${(length - MAX_PASSAGE_LENGTH).toString()} characters over.`);
      }

      return;
    }

    const session = currentSession();
    const lastPassageId = view.passages.at(-1)?.id ?? null;
    const sentBefore = sentAfter;
    setSending(true);
    setError(null);
    setSentAfter(lastPassageId);
    drafts.save(view.me, {
      text: draft,
      startsParagraph,
      sentAfter: lastPassageId,
      replacedDraft,
    });
    // Empty where the browser refuses storage, which must not read as a change made elsewhere.
    const storedAsSent = drafts.read(view.me).text;
    const added = (passageId: string): void => {
      drafts.clearIfStill(view.me, draft);
      tellPassageAdded({
        storyId,
        participantId: view.me,
        turnVersion: view.turn.version,
        passageId,
        text: draft,
        startsParagraph,
      });
      refetch();
    };
    void (async () => {
      const request = createPassage(storyId, {
        text: draft,
        turnVersion: view.turn.version,
        startsParagraph,
      });
      const limit = { passed: false };
      const result = await resultWithin(STORY_WAIT_LIMIT_MS, request, () => {
        limit.passed = true;
      });
      const outcome = sendOutcome(result, limit.passed);
      const failure = sendErrorFor(outcome, view.turn.version);
      if (result.ok) {
        // The next person on the device has not read this far.
        if (currentSession() === session) {
          lastReadPassage.reach(storyId, result.value.passageId);
        }
        setSentPassageId(result.value.passageId);
        added(result.value.passageId);
      }
      if (!limit.passed && !result.ok && lacksLegalDocumentAcceptance(result.failure)) {
        // The story doesn't have these words, so they must not be looked for in it.
        setSending(false);
        if (agreed) {
          onTermsRefusedAgain();
        }
        const stored = drafts.read(view.me);
        // Another tab may have saved other words meanwhile, or a sign-out cleared them.
        if (stored.text !== storedAsSent) {
          setDraftState({ draft: stored.text, replacedDraft: stored.replacedDraft ?? null });
          setStartsParagraph(stored.startsParagraph);
          setSentAfter(stored.sentAfter);
          if (!agreed && stored.text !== "") {
            setError(sendErrorFor(NOT_ADDED, view.turn.version));
          }
          return;
        }

        setSentAfter(sentBefore);
        drafts.save(view.me, {
          text: draft,
          startsParagraph,
          sentAfter: sentBefore,
          replacedDraft,
        });
        if (!agreed) {
          onTermsMissing();
        }
        return;
      }
      if (outcome.type === "failed") {
        updateThen(
          () => {
            setSending(false);
            setError(failure);
          },
          failure?.refusesText === true ? onTextRefused : doNothing,
        );
        if (outcome.refetch) {
          refetch();
        }
      }
      if (limit.passed) {
        const late = await request;
        // The writer may have changed the words since. The field empties only if it still holds these,
        // and the reader may have read past the passage.
        if (late.ok) {
          added(late.value.passageId);
        } else if (late.failure.type !== "network") {
          // Too late to ask for the terms, as the words may have changed. Adding again asks.
          const forTerms = lacksLegalDocumentAcceptance(late.failure);
          const refusal = forTerms && !agreed ? NOT_ADDED : sendOutcome(late);
          // The page says that the terms have changed, so no line here says it again.
          const saidByPage = forTerms && agreed;
          if (saidByPage) {
            onTermsRefusedAgain();
          }
          // An edit or another send has cleared the line that this one takes the place of.
          const told = saidByPage ? null : sendErrorFor(refusal, view.turn.version);
          updateThen(
            () => {
              setError((shown) => (shown === failure ? told : shown));
            },
            told?.refusesText === true ? tellPageOfRefusal : doNothing,
          );
          if (refusal.type === "failed" && refusal.refetch) {
            refetch();
          }
        }
      }
    })();
  };

  return {
    draft,
    length,
    startsParagraph,
    hasReplacedDraft: replacedDraft !== null,
    suggestionUnchanged: replacedDraft !== null && draft === picked,
    sending,
    error: error?.notice ?? null,
    textRefused: error?.refusesText ?? false,
    turnLost: myTurn || !hasDraft ? null : (turnLost ?? turnLostLine(null, now)),
    focused,
    composing,
    idle: myTurn && !focused && !sending && !hasDraft,
    ready: myTurn && validatePassage(draft).ok,
    myTurn,
    edit: (text) => {
      if (sending) {
        return;
      }

      const heard = lengthAnnouncement(length, passageLength(text));
      if (heard !== null) {
        announce(heard);
      }
      change(editDraft({ draft, replacedDraft }, text));
    },
    setStartsParagraph: (starts) => {
      change({ draft, replacedDraft }, starts);
    },
    setFocused,
    send: () => {
      sendDraft(false);
    },
    sendAgreed: () => {
      sendDraft(true);
    },
    pick: (suggestion) => {
      if (!sending) {
        setPicked(suggestion);
      }
      change(applySuggestion({ draft, replacedDraft }, suggestion));
    },
    restore: () => {
      change(undoSuggestion({ draft, replacedDraft }));
    },
    discard: () => {
      drafts.clear(view.me);
      setDraftState({ draft: "", replacedDraft: null });
      setStartsParagraph(false);
    },
  };
}

const NOT_ADDED: SendOutcome = {
  type: "failed",
  refetch: false,
  notice: "Couldn’t add your passage. Try again.",
};

function sendErrorFor(outcome: SendOutcome, turnVersion: number): SendError | null {
  return outcome.type === "sent"
    ? null
    : {
        notice: outcome.notice,
        turnVersion: outcome.refetch ? null : turnVersion,
        refusesText: outcome.refusesText === true,
      };
}

function doNothing(): void {}
