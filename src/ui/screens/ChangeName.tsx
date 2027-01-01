import { useRef, useState, type ReactNode } from "react";
import { Keyboard } from "react-native";
import { Button, H2, Paragraph, YStack, isWeb } from "tamagui";

import type { RenameResponse } from "../../shared/api";
import { validateDisplayName } from "../../shared/validation";
import { changeDefaultName, type ApiFailure } from "../../client/api/api";
import { useBlocks } from "../../client/hooks/useBlocks";
import { useUserName } from "../../client/hooks/useUserName";
import { describeFailure } from "../../client/logic/messages";
import {
  RENAME_CHOICES,
  USE_NAME_IN,
  isRenameReady,
  nameRefusal,
  renamedLine,
  type NameProblem,
} from "../../client/logic/userName";
import { focusAtEnd, focusOrAnnounce } from "../../client/platform/platformFocus";
import { keeperForDefaultName } from "../../client/services/ownName";
import { NameChanged } from "../domain-components/NameChanged";
import { NameInput } from "../domain-components/NameInput";
import { ChoiceList } from "../shell/ChoiceList";
import { RouteLink } from "../shell/RouteLink";
import { SimplePage } from "../shell/SimplePage";
import { TextWithLinks } from "../shell/TextWithLinks";
import {
  DOCKED_BUTTON_TEXT,
  buttonTextStyle,
  keepsFieldFocus,
  notYetButton,
  primaryButton,
  secondaryButton,
} from "../shell/buttonStyles";
import { bodyTextStyle, linkStyle, noteStyle, pageTitleStyle } from "../shell/textStyles";

const TITLE = "Change your name";

/** `/change-name`: the name filled in next time, and whether the stories there are take it too. */
export function ChangeName() {
  const { load, reload } = useUserName();

  if (load.type === "loaded" && load.displayName !== null) {
    return <ChangeNameForm name={load.displayName} />;
  }

  return (
    <NamePage>
      {load.type === "loading" ? (
        <Paragraph role="status" {...noteStyle} color="muted">
          Loading…
        </Paragraph>
      ) : load.type === "failed" ? (
        <YStack role="alert" gap="3" items="flex-start">
          <Paragraph {...noteStyle}>Couldn’t load your name.</Paragraph>
          <Button {...secondaryButton} onPress={reload}>
            Try again
          </Button>
        </YStack>
      ) : (
        <Paragraph {...bodyTextStyle}>
          You haven’t chosen a name yet. You choose one when you start or join a story.
        </Paragraph>
      )}
    </NamePage>
  );
}

function NamePage({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <SimplePage
      title={TITLE}
      action={action}
      below={
        // A store app's header has its own way back.
        isWeb && (
          <YStack pt="2" items="flex-start">
            <RouteLink href="/settings" {...linkStyle}>
              Back to Settings
            </RouteLink>
          </YStack>
        )
      }
    >
      {isWeb && <H2 {...pageTitleStyle}>{TITLE}</H2>}
      {children}
    </SimplePage>
  );
}

interface Refusal {
  failure: ApiFailure;
  tried: string;
}

const NO_NAME: NameProblem = { message: "Enter a name.", offersSignIn: false };

function ChangeNameForm({ name }: { name: string }) {
  const blocks = useBlocks();
  // Null until the field is typed in, so that it follows a name which arrives later.
  const [text, setText] = useState<string | null>(null);
  const typed = text ?? name;
  const [choice, setChoice] = useState(RENAME_CHOICES[0].value);
  const [hasChosen, setHasChosen] = useState(false);
  const [sending, setSending] = useState(false);
  const [asksForName, setAsksForName] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [renamed, setRenamed] = useState<{ line: string; answer: RenameResponse } | null>(null);
  const field = useRef<unknown>(null);
  // Said once the result is on the page: in a store app that is some time after the answer arrives.
  const toSay = useRef<string | null>(null);
  const ready = isRenameReady(name, typed, hasChosen);
  const aboutName =
    refusal === null
      ? null
      : nameRefusal(refusal.failure, {
          tried: refusal.tried,
          isKnown: true,
          isSignedIn: true,
        });

  const save = (): void => {
    const checked = validateDisplayName(typed);
    if (sending) {
      return;
    }
    if (!checked.ok || !ready) {
      setAsksForName(!checked.ok && checked.reason === "empty");
      focusAtEnd(field.current);
      return;
    }

    const displayName = checked.value;
    setRefusal(null);
    setSending(true);
    const keepName = keeperForDefaultName();
    void (async () => {
      const answer = await changeDefaultName({ displayName, useDisplayNameIn: choice });
      if (!answer.ok) {
        const failed = { failure: answer.failure, tried: displayName };
        setSending(false);
        setRefusal(failed);
        return;
      }

      blocks.authorsSeen(
        answer.value.storiesWithNameTaken
          .filter((story) => !story.openingIsMine)
          .map((story) => story.openingAuthorId),
      );
      Keyboard.dismiss();
      const line = renamedLine(displayName, choice, answer.value);
      toSay.current = line;
      setSending(false);
      setText(null);
      setHasChosen(false);
      setRenamed({ line, answer: answer.value });
      keepName(displayName);
    })();
  };

  return (
    <NamePage
      action={
        renamed !== null ? undefined : (
          <>
            {refusal !== null && aboutName === null && (
              <Paragraph role="alert" {...noteStyle} {...DOCKED_BUTTON_TEXT} color="error">
                <TextWithLinks>
                  {describeFailure(refusal.failure, {}, "Couldn’t change your name. Try again.")}
                </TextWithLinks>
              </Paragraph>
            )}
            <Button
              {...(ready || sending ? primaryButton : notYetButton)}
              aria-busy={sending}
              onPress={save}
              {...keepsFieldFocus}
            >
              <Button.Text
                {...DOCKED_BUTTON_TEXT}
                {...buttonTextStyle}
                color={ready || sending ? "on-primary" : "muted"}
              >
                {sending ? "Changing…" : "Change my name"}
              </Button.Text>
            </Button>
          </>
        )
      }
    >
      <NameInput
        entry={{
          typed,
          type(next) {
            setText(next);
            setAsksForName(false);
            setRefusal(null);
            setRenamed(null);
          },
          problem: asksForName ? NO_NAME : aboutName,
          attachField(node) {
            field.current = node;
          },
          focusChanged: () => undefined,
        }}
        onSubmit={save}
        submitting={sending}
        offersSettings={false}
      />
      {renamed === null ? (
        <ChoiceList
          label={USE_NAME_IN}
          choices={RENAME_CHOICES}
          chosen={choice}
          onChoose={(value) => {
            setChoice(value);
            setHasChosen(true);
          }}
        />
      ) : (
        <NameChanged
          name={name}
          line={renamed.line}
          renamed={renamed.answer}
          attachResult={(node) => {
            if (node !== null && toSay.current !== null) {
              focusOrAnnounce(node, toSay.current);
              toSay.current = null;
            }
          }}
        />
      )}
    </NamePage>
  );
}
