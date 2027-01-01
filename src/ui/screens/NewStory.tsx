import { useNavigation, useRouter } from "expo-router";
import { useContext, useId, useRef, useState, type Ref } from "react";
import { Keyboard, useWindowDimensions } from "react-native";
import {
  Button,
  H2,
  Paragraph,
  VisuallyHidden,
  XStack,
  YStack,
  isWeb,
  type TamaguiElement,
} from "tamagui";

import { COPYRIGHT_TERMS_ID, currentVersion } from "../../shared/legalDocuments";
import { MAX_PASSAGE_LENGTH, passageLength } from "../../shared/validation";
import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useNameEntry, type NameEntry } from "../../client/hooks/useNameEntry";
import { useOpeningDraft } from "../../client/hooks/useOpeningDraft";
import { useStore } from "../../client/hooks/useStore";
import { useTermsOfService } from "../../client/hooks/useTermsOfService";
import { useFontScale } from "../../client/hooks/useFontScale";
import { useLatestCall } from "../../client/hooks/useLatestCall";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { useUserName } from "../../client/hooks/useUserName";
import { isSuspensionRefusal } from "../../client/logic/messages";
import {
  newStoryButton,
  newStoryNote,
  newStoryPress,
  openingRefusal,
  startProblem,
  type NewStoryForm,
} from "../../client/logic/newStory";
import { passageType } from "../../client/logic/passageFieldHeight";
import { lengthAnnouncement } from "../../client/logic/passageLength";
import { SIGN_IN_FROM_NEW_STORY } from "../../client/logic/signInPath";
import { PAGE_EDGE, STORY_COLUMN } from "../../client/logic/storyLayout";
import { nameRefusal } from "../../client/logic/userName";
import { SUSPENDED_MESSAGE } from "../../client/logic/support";
import { lacksLegalDocumentAcceptance } from "../../client/logic/termsOfService";
import { isSubmitChord } from "../../client/logic/submitChord";
import { announce } from "../../client/platform/platformAnnounce";
import { updateThen } from "../../client/platform/platformCommit";
import { focusAtEnd, focusOrAnnounce } from "../../client/platform/platformFocus";
import { onStoryStarted, storyStart } from "../../client/services/storyStart";
import { CopyrightTermsSummary } from "../domain-components/CopyrightTermsSummary";
import { LengthBar } from "../domain-components/LengthBar";
import { NameField } from "../domain-components/NameField";
import { SuspensionNotice } from "../domain-components/SuspensionNotice";
import { TermsChangedAction } from "../domain-components/TermsChangedAction";
import { TermsOfServiceGate } from "../domain-components/TermsOfServiceGate";
import { WritingField } from "../domain-components/WritingField";
import { AnnouncementRegion } from "../shell/AnnouncementRegion";
import {
  DOCKED_BUTTON_TEXT,
  buttonTextStyle,
  keepsFieldFocus,
  notYetButton,
  primaryButton,
} from "../shell/buttonStyles";
import { PageFieldsContext } from "../shell/PageFieldsContext";
import { useHeldLabelWidth } from "../shell/useHeldLabelWidth";
import { SimplePage, useIsActionDocked, useIsDockCrowded } from "../shell/SimplePage";
import { TextWithLinks } from "../shell/TextWithLinks";
import { noteStyle, sectionTitleStyle } from "../shell/textStyles";

const TITLE = "New story";
const WHAT_COMES_NEXT = "When you start the story, you get a link to share so others can join.";

/** `/new-story`: write the opening, then say who you are, then start the story. */
export function NewStory() {
  const router = useRouter();
  const navigation = useNavigation();
  const layout = useStoryLayout();
  const lengthLabelId = useId();
  const { isSignedIn } = useAccountSession();
  const { sending: storyIsSending, failure, earlier, refusedOpening } = useStore(storyStart);
  // Holds until the page has gone, so that it never offers a story that has just started.
  const [sentHere, setSentHere] = useState(false);
  const sending = storyIsSending || sentHere;
  const { opening, setOpening, account } = useOpeningDraft(sentHere);
  const name = useNameEntry(useUserName(onStoryStarted), isSignedIn === true);
  const [nameAsked, setNameAsked] = useState(false);
  const field = useRef<unknown>(null);
  const notice = useRef<TamaguiElement>(null);
  const desk = layout.kind === "desk";
  const buttonId = useId();
  const terms = useTermsOfService(buttonId);
  const form: NewStoryForm = {
    length: passageLength(opening),
    nameStep: name.step,
    nameReady: name.ready,
    nameAsked,
  };
  const asksName = nameAsked && name.step !== "known";
  // Kept through any change to the page: nothing on it can get past a suspension.
  const suspended = isSuspensionRefusal(failure);
  // Said with the button that accepts them, once there is an opening for it to start a story with.
  const offersTerms =
    !suspended &&
    !terms.outdated &&
    form.length > 0 &&
    newStoryButton(form).label === "Agree and start";
  const warnsOfAnEarlierTry = earlier === "unanswered" && startProblem(failure, earlier) !== null;
  const crowded = useIsDockCrowded(warnsOfAnEarlierTry);
  const summaryInPage = offersTerms && crowded;
  // Set when the page that sent the name had closed before the answer came.
  const refusedName = failure === null ? null : nameRefusal(failure, isSignedIn === true);
  if (refusedName !== null && !nameAsked) {
    setNameAsked(true);
  }
  const nameProblem = asksName ? (refusedName?.problem ?? null) : null;

  // The opening can change from another tab or account while the refusal of it stands.
  const openingProblem =
    sending || opening !== refusedOpening ? null : openingRefusal(failure, earlier);
  const focusRefusedOpening = useLatestCall(() => {
    if (openingProblem !== null) {
      focusAtEnd(field.current);
    }
  });

  const writeOpening = (): void => {
    focusAtEnd(field.current);
  };

  /** `agreed` when the terms were just accepted, so that a second refusal is not asked about again. */
  const send = async (request: { displayName?: string }, agreed: boolean): Promise<void> => {
    setSentHere(true);
    const nameVisits = name.timesFocused();
    // A refusal over the name is told beside its field, which is gone once the page has closed.
    const result = await storyStart.send(
      { ...request, copyrightTermsVersion: currentVersion(COPYRIGHT_TERMS_ID).version, opening },
      account,
      (refusal) => {
        // Never kept for a later visit, where it would say the terms changed to someone never asked.
        if (lacksLegalDocumentAcceptance(refusal)) {
          if (agreed) {
            terms.refusedAgain();
          } else if (field.current !== null) {
            terms.ask();
          }
          return true;
        }

        return field.current !== null && name.refused(refusal);
      },
    );

    // The writer may have gone elsewhere meanwhile, and the story then waits in their list.
    if (result?.ok === true && navigation.isFocused()) {
      Keyboard.dismiss();
      router.replace(`/${result.value}`);
      return;
    }

    updateThen(
      () => {
        setSentHere(false);
      },
      () => {
        // Never taken from the name, or back from a page the writer has gone to.
        const wentToName = name.timesFocused() !== nameVisits;
        if (wentToName || !navigation.isFocused()) {
          return;
        }
        // The button has gone, and the notice says why.
        if (result?.ok === false && isSuspensionRefusal(result.failure)) {
          focusOrAnnounce(notice.current, SUSPENDED_MESSAGE);
        } else {
          focusRefusedOpening();
        }
      },
    );
  };

  const press = (agreed = false): void => {
    if (sending || terms.outdated || suspended) {
      return;
    }

    switch (newStoryPress(form)) {
      case "too-long": {
        announce(
          `Too long to start. ${(form.length - MAX_PASSAGE_LENGTH).toString()} characters over.`,
        );
        return;
      }
      case "write": {
        writeOpening();
        return;
      }
      case "ask-name": {
        updateThen(() => {
          setNameAsked(true);
        }, name.focus);
        return;
      }
      case "retry-name": {
        setNameAsked(true);
        name.reload();
        return;
      }
      case "wait": {
        return;
      }
      case "send": {
        const request = name.forRequest();
        if (request !== null) {
          void send(request, agreed);
        }
      }
    }
  };

  const write = (text: string): boolean => {
    if (sending) {
      return false;
    }

    const heard = lengthAnnouncement(form.length, passageLength(text));
    if (heard !== null) {
      announce(heard);
    }
    setOpening(text);
    storyStart.forgetOutcome("opening");

    return true;
  };

  const pressButton = (): void => {
    press();
  };

  const nameEntry: NameEntry = {
    ...name,
    problem: name.problem ?? nameProblem,
    type(text) {
      name.type(text);
      storyStart.forgetOutcome("displayName");
    },
  };

  const page = (
    <SimplePage
      title={TITLE}
      rail={
        <YStack gap="2">
          <H2 {...sectionTitleStyle}>{TITLE}</H2>
          <Paragraph {...noteStyle} color="muted">
            Write the opening. {WHAT_COMES_NEXT}
          </Paragraph>
        </YStack>
      }
      action={
        <StartTools
          buttonId={buttonId}
          form={form}
          sending={sending}
          suspended={suspended}
          noticeRef={notice}
          outdated={terms.outdated}
          showsTerms={offersTerms && !summaryInPage}
          error={sending || nameEntry.problem !== null ? null : startProblem(failure, earlier)}
          noteId={lengthLabelId}
          startedLate={earlier === "started"}
          onPress={pressButton}
        />
      }
      actionHasEdge
      onPressEmpty={writeOpening}
    >
      {isWeb && !desk && (
        <VisuallyHidden>
          <H2>{TITLE}</H2>
        </VisuallyHidden>
      )}
      <OpeningField
        value={opening}
        onChange={write}
        // A store app's field that turns read-only closes the keyboard, and can't take the cursor
        // back in time to show a refusal. What is typed there meanwhile is dropped.
        readOnly={isWeb && sending}
        attachField={(node) => {
          field.current = node;
        }}
        refusal={openingProblem}
        lengthLabelId={lengthLabelId}
        onSubmit={pressButton}
      />
      {!desk && opening === "" && !asksName && !suspended && (
        <Paragraph {...noteStyle} color="muted">
          {WHAT_COMES_NEXT}
        </Paragraph>
      )}
      {asksName && (
        <YStack mt="2" pt="4" borderTopWidth={1} borderColor="soft">
          <NameField
            entry={nameEntry}
            onSubmit={pressButton}
            submitting={sending}
            signInHref={SIGN_IN_FROM_NEW_STORY}
          />
        </YStack>
      )}
      {summaryInPage && <CopyrightTermsSummary />}
      <AnnouncementRegion />
    </SimplePage>
  );

  return (
    <TermsOfServiceGate
      terms={terms}
      action="start"
      onAgreed={() => {
        press(true);
      }}
    >
      {page}
    </TermsOfServiceGate>
  );
}

interface OpeningFieldProps {
  value: string;
  onChange: (text: string) => boolean;
  readOnly: boolean;
  attachField: (node: unknown) => void;
  /** Why the opening was refused, or null. */
  refusal: string | null;
  lengthLabelId: string;
  onSubmit: () => void;
}

/** The opening's field, which the page around it keeps in view down to the line being written. */
function OpeningField({
  value,
  onChange,
  readOnly,
  attachField,
  refusal,
  lengthLabelId,
  onSubmit,
}: OpeningFieldProps) {
  const { kind } = useStoryLayout();
  const page = useContext(PageFieldsContext);
  const place = useRef<unknown>(null);
  const textToCaret = useRef<unknown>(null);
  const said = useRef<unknown>(null);
  const refusalId = useId();
  const textScale = useFontScale();
  const wide = kind !== "phone";

  return (
    <>
      <WritingField
        label="Opening"
        placeholder="Write the opening…"
        value={value}
        onChange={onChange}
        wide={wide}
        readOnly={readOnly}
        // A phone's browser opens its keyboard only for a tap, so focus there would show a field with none.
        startsFocused={!isWeb || kind === "desk"}
        fieldRef={attachField}
        placeRef={(node) => {
          place.current = node;
        }}
        caretRef={(node) => {
          textToCaret.current = node;
        }}
        lengthLabelId={lengthLabelId}
        {...(refusal !== null && { refusalId })}
        onFocus={() => {
          page.focused(() => ({
            field: place.current,
            under: said.current,
            caret: {
              text: textToCaret.current,
              lineHeight: passageType(wide).lineHeight * textScale,
            },
          }));
        }}
        onBlur={page.blurred}
        onCaretLine={page.changed}
        onKey={(event) => {
          const submits = isSubmitChord(event);
          if (submits) {
            onSubmit();
          }

          return submits;
        }}
      />
      {refusal !== null && (
        <YStack
          ref={(node: unknown) => {
            said.current = node;
          }}
          // It may have been drawn behind the keyboard.
          onLayout={page.changed}
        >
          <Paragraph id={refusalId} role="alert" {...noteStyle} color="error">
            <TextWithLinks>{refusal}</TextWithLinks>
          </Paragraph>
        </YStack>
      )}
    </>
  );
}

interface StartToolsProps {
  buttonId: string;
  form: NewStoryForm;
  sending: boolean;
  suspended: boolean;
  noticeRef: Ref<TamaguiElement>;
  outdated: boolean;
  showsTerms: boolean;
  error: string | null;
  startedLate: boolean;
  noteId: string;
  onPress: () => void;
}

/** How long the opening is, the button, and what is missing. */
function StartTools(props: StartToolsProps) {
  const { buttonId, form, sending, outdated, showsTerms, error } = props;
  const { startedLate, noteId, onPress, suspended, noticeRef } = props;
  const layout = useStoryLayout();
  const docked = useIsActionDocked();
  const phone = layout.kind === "phone";
  // A dock wider than the story's column sets this in by itself, level with the page.
  const insetByColumn = useWindowDimensions().width >= STORY_COLUMN + 2 * PAGE_EDGE;
  const edgeToEdge = docked && phone && !insetByColumn;
  const over = form.length > MAX_PASSAGE_LENGTH;
  const { label, ready } = newStoryButton(form);
  const looksReady = ready || sending;
  const heldLabelWidth = useHeldLabelWidth(sending);
  // The length bar runs to the edges of a phone's dock, and what is under it lines up with the page.
  const rowInset = edgeToEdge ? ({ px: "2" } as const) : {};

  const button = (
    <Button
      key="start"
      id={buttonId}
      {...(looksReady ? primaryButton : notYetButton)}
      shrink={0}
      aria-busy={sending}
      onPress={onPress}
      {...keepsFieldFocus}
    >
      <YStack items="center" {...heldLabelWidth}>
        <Button.Text
          {...DOCKED_BUTTON_TEXT}
          {...buttonTextStyle}
          color={looksReady ? "on-primary" : "muted"}
        >
          {sending ? "Starting…" : label}
        </Button.Text>
      </YStack>
    </Button>
  );
  const note = (
    <Paragraph
      key="note"
      id={noteId}
      fontSize={15}
      lineHeight="18px"
      color={over ? "error" : "muted"}
      fontWeight={over ? "600" : "400"}
      // A count broken into letters can't be read, so at a large text size it takes a line of its own.
      shrink={0}
      maxW="100%"
      {...(docked && { grow: 1 })}
      {...DOCKED_BUTTON_TEXT}
    >
      {newStoryNote(form, !phone && !layout.largeText)}
    </Paragraph>
  );

  if (suspended) {
    return (
      <YStack w="100%" {...(docked && !insetByColumn && { px: phone ? 12 : "5" })}>
        <YStack {...(docked && { pt: "2" })} {...rowInset}>
          <SuspensionNotice said focusRef={noticeRef} />
        </YStack>
      </YStack>
    );
  }

  return (
    <YStack w="100%" {...(docked && !insetByColumn && { px: phone ? 12 : "5" })}>
      <LengthBar length={form.length} phone={edgeToEdge} gapBelow={docked ? 10 : 12} />
      {/* Always there, because a screen reader often misses a status that appears whole. */}
      <YStack role="status">
        {startedLate && (
          <Paragraph {...noteStyle} color="muted" mb="2" {...rowInset}>
            Your story has started. It’s in your stories.
          </Paragraph>
        )}
      </YStack>
      {showsTerms && (
        <YStack mb="2" {...rowInset}>
          <CopyrightTermsSummary />
        </YStack>
      )}
      {error !== null && !outdated && (
        <Paragraph
          role="alert"
          {...noteStyle}
          {...DOCKED_BUTTON_TEXT}
          color="error"
          mb="2"
          {...rowInset}
        >
          <TextWithLinks>{error}</TextWithLinks>
        </Paragraph>
      )}
      {outdated ? (
        <YStack gap="2" {...(!docked && { items: "flex-start" })} {...rowInset}>
          <TermsChangedAction />
        </YStack>
      ) : (
        <XStack
          items="center"
          gap="3"
          rowGap={6}
          flexWrap="wrap"
          {...(docked && { justify: "flex-end" })}
          {...rowInset}
        >
          {docked ? [note, button] : [button, note]}
          {layout.kind === "desk" && ready && !sending && (
            <Paragraph
              aria-hidden
              display="flex touchable:none"
              color="muted"
              fontSize={14}
              lineHeight="18px"
            >
              ⌘↵
            </Paragraph>
          )}
        </XStack>
      )}
    </YStack>
  );
}
