import { useNavigation, useRouter } from "expo-router";
import { useContext, useId, useRef, useState } from "react";
import { Keyboard } from "react-native";
import { Button, H2, Paragraph, VisuallyHidden, XStack, YStack, isWeb } from "tamagui";

import { COPYRIGHT_TERMS_ID, currentVersion } from "../../shared/legalDocuments";
import { MAX_PASSAGE_LENGTH, passageLength } from "../../shared/validation";
import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useNameEntry, type NameEntry } from "../../client/hooks/useNameEntry";
import { useOpeningDraft } from "../../client/hooks/useOpeningDraft";
import { useStore } from "../../client/hooks/useStore";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { useUserName } from "../../client/hooks/useUserName";
import {
  newStoryButton,
  newStoryNote,
  newStoryPress,
  startProblem,
  type NewStoryForm,
} from "../../client/logic/newStory";
import { passageType } from "../../client/logic/passageFieldHeight";
import { lengthAnnouncement } from "../../client/logic/passageLength";
import { SIGN_IN_FROM_NEW_STORY } from "../../client/logic/signInPath";
import { nameRefusal } from "../../client/logic/userName";
import { isSubmitChord } from "../../client/logic/submitChord";
import { announce } from "../../client/platform/platformAnnounce";
import { updateThen } from "../../client/platform/platformCommit";
import { focusAtEnd } from "../../client/platform/platformFocus";
import { onStoryStarted, storyStart } from "../../client/services/storyStart";
import { LengthBar } from "../domain-components/LengthBar";
import { NameField } from "../domain-components/NameField";
import { WritingField } from "../domain-components/WritingField";
import { AnnouncementRegion } from "../shell/AnnouncementRegion";
import {
  buttonTextStyle,
  keepsFieldFocus,
  notYetButton,
  primaryButton,
} from "../shell/buttonStyles";
import { PageFieldsContext } from "../shell/PageFieldsContext";
import { SimplePage, useIsActionDocked } from "../shell/SimplePage";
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
  const { sending: storyIsSending, failure, earlier } = useStore(storyStart);
  // Holds until the page has gone, so that it never offers a story that has just started.
  const [sentHere, setSentHere] = useState(false);
  const sending = storyIsSending || sentHere;
  const { opening, setOpening, account } = useOpeningDraft(sentHere);
  const name = useNameEntry(useUserName(onStoryStarted), isSignedIn === true);
  const [nameAsked, setNameAsked] = useState(false);
  const field = useRef<unknown>(null);
  const desk = layout.kind === "desk";
  const form: NewStoryForm = {
    length: passageLength(opening),
    nameStep: name.step,
    nameReady: name.ready,
    nameAsked,
  };
  const asksName = nameAsked && name.step !== "known";
  // Set when the page that sent the name had closed before the answer came.
  const refusedName = failure === null ? null : nameRefusal(failure, isSignedIn === true);
  if (refusedName !== null && !nameAsked) {
    setNameAsked(true);
  }
  const nameProblem = asksName ? (refusedName?.problem ?? null) : null;

  const writeOpening = (): void => {
    focusAtEnd(field.current);
  };

  const send = async (request: { displayName?: string }): Promise<void> => {
    setSentHere(true);
    // A refusal over the name is told beside its field, which is gone once the page has closed.
    const result = await storyStart.send(
      { ...request, copyrightTermsVersion: currentVersion(COPYRIGHT_TERMS_ID).version, opening },
      account,
      (refusal) => field.current !== null && name.refused(refusal),
    );

    // The writer may have gone elsewhere meanwhile, and the story then waits in their list.
    if (result?.ok === true && navigation.isFocused()) {
      Keyboard.dismiss();
      router.replace(`/${result.value}`);
    } else {
      setSentHere(false);
    }
  };

  const press = (): void => {
    if (sending) {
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
          void send(request);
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
    storyStart.forgetOutcome();

    return true;
  };

  const nameEntry: NameEntry = {
    ...name,
    problem: name.problem ?? nameProblem,
    type(text) {
      name.type(text);
      storyStart.forgetOutcome();
    },
  };

  return (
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
          form={form}
          sending={sending}
          error={sending || nameEntry.problem !== null ? null : startProblem(failure, earlier)}
          noteId={lengthLabelId}
          startedLate={earlier === "started"}
          onPress={press}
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
        readOnly={sending}
        attachField={(node) => {
          field.current = node;
        }}
        lengthLabelId={lengthLabelId}
        onSubmit={press}
      />
      {!desk && opening === "" && !asksName && (
        <Paragraph {...noteStyle} color="muted">
          {WHAT_COMES_NEXT}
        </Paragraph>
      )}
      {asksName && (
        <YStack mt="2" pt="4" borderTopWidth={1} borderColor="soft">
          <NameField
            entry={nameEntry}
            onSubmit={press}
            submitting={sending}
            signInHref={SIGN_IN_FROM_NEW_STORY}
          />
        </YStack>
      )}
      <AnnouncementRegion />
    </SimplePage>
  );
}

interface OpeningFieldProps {
  value: string;
  onChange: (text: string) => boolean;
  readOnly: boolean;
  attachField: (node: unknown) => void;
  lengthLabelId: string;
  onSubmit: () => void;
}

/** The opening's field, which the page around it keeps in view down to the line being written. */
function OpeningField({
  value,
  onChange,
  readOnly,
  attachField,
  lengthLabelId,
  onSubmit,
}: OpeningFieldProps) {
  const { kind } = useStoryLayout();
  const page = useContext(PageFieldsContext);
  const place = useRef<unknown>(null);
  const textToCaret = useRef<unknown>(null);
  const wide = kind !== "phone";

  return (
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
      onFocus={() => {
        page.focused(() => ({
          field: place.current,
          caret: { text: textToCaret.current, lineHeight: passageType(wide).lineHeight },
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
  );
}

/** Leaves room above a phone's keyboard for the words being written. */
const LARGEST_TEXT = { maxFontSizeMultiplier: 1.6 } as const;

interface StartToolsProps {
  form: NewStoryForm;
  sending: boolean;
  error: string | null;
  startedLate: boolean;
  noteId: string;
  onPress: () => void;
}

/** How long the opening is, the button, and what is missing. */
function StartTools({ form, sending, error, startedLate, noteId, onPress }: StartToolsProps) {
  const layout = useStoryLayout();
  const docked = useIsActionDocked();
  const phone = layout.kind === "phone";
  const over = form.length > MAX_PASSAGE_LENGTH;
  const { label, ready } = newStoryButton(form);
  const looksReady = ready || sending;
  // The length bar runs to the edges of a phone's dock, and what is under it lines up with the page.
  const rowInset = docked && phone ? ({ px: "1" } as const) : {};

  const button = (
    <Button
      key="start"
      {...(looksReady ? primaryButton : notYetButton)}
      shrink={0}
      aria-busy={sending}
      onPress={onPress}
      {...keepsFieldFocus}
    >
      <Button.Text
        {...LARGEST_TEXT}
        {...buttonTextStyle}
        color={looksReady ? "on-primary" : "muted"}
      >
        {sending ? "Starting…" : label}
      </Button.Text>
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
      {...LARGEST_TEXT}
    >
      {newStoryNote(form, !phone && !layout.largeText)}
    </Paragraph>
  );

  return (
    <YStack w="100%" {...(docked && { px: phone ? 12 : "5" })}>
      <LengthBar length={form.length} phone={phone} gapBelow={docked ? 10 : 12} />
      {/* Always there, because a screen reader often misses a status that appears whole. */}
      <YStack role="status">
        {startedLate && (
          <Paragraph {...noteStyle} color="muted" mb="2" {...rowInset}>
            Your story has started. It’s in your stories.
          </Paragraph>
        )}
      </YStack>
      {error !== null && (
        <Paragraph role="alert" {...noteStyle} color="error" mb="2" {...rowInset}>
          {error}
        </Paragraph>
      )}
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
    </YStack>
  );
}
