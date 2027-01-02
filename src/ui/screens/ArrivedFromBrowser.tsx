import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState, type ReactNode } from "react";
import { Button, H2, Paragraph, Spinner, YStack } from "tamagui";
import { z } from "zod";

import { useBlocks } from "../../client/hooks/useBlocks";
import { useStore } from "../../client/hooks/useStore";
import {
  describeHandoverFailure,
  handoverProblem,
  handoverQuestion,
} from "../../client/logic/handoverWords";
import { focusOrAnnounce } from "../../client/platform/platformFocus";
import { appSecret } from "../../client/platform/platformAppSecret";
import {
  createArrivedPass,
  type ArrivedPass,
  type ArrivedPassState,
} from "../../client/services/handover";
import { BlocksLoadFailure } from "../domain-components/BlocksLoadFailure";
import { Opening } from "../domain-components/Opening";
import { SimplePage } from "../shell/SimplePage";
import { TextWithLinks } from "../shell/TextWithLinks";
import {
  DOCKED_BUTTON_TEXT,
  buttonTextStyle,
  primaryButton,
  textButton,
} from "../shell/buttonStyles";
import { bodyTextStyle, noteStyle, pageTitleStyle } from "../shell/textStyles";
import { NotFound } from "./NotFound";

// The app's own scheme loses what follows a `#`, so a pass the app asked for comes in the query.
const askedForSchema = z.object({ pass: z.string() }).transform(({ pass }) => pass);
const pageStartedSchema = z.object({ "#": z.string() }).transform((params) => params["#"]);

/** `/continue?pass=…`: back from the browser that the app opened. */
export function ContinueFromBrowser() {
  const pass = askedForSchema.safeParse(useLocalSearchParams());

  return <ArrivedFromBrowser type="app_started" secret={pass.data} />;
}

/** `/open#…`: from a button on a page in the browser. */
export function OpenFromBrowser() {
  const pass = pageStartedSchema.safeParse(useLocalSearchParams());

  return <ArrivedFromBrowser type="page_started" secret={pass.data} />;
}

interface ArrivedFromBrowserProps {
  type: ArrivedPass["type"];
  /** Missing when the address has none, such as one typed in by hand. */
  secret: string | undefined;
}

function ArrivedFromBrowser({ type, secret }: ArrivedFromBrowserProps) {
  // Only a store app takes a person over, and it alone has somewhere to keep a secret.
  if (appSecret === null || secret === undefined) {
    return <NotFound />;
  }

  // The same page stays for a second link, which must not be answered with the first one's person.
  return <PassPage key={secret} type={type} secret={secret} />;
}

function PassPage({ type, secret }: ArrivedPass) {
  const router = useRouter();
  const { authorsSeen } = useBlocks();
  // A link can start the app, and then there is no page under this one to go back to.
  const leave = (): void => {
    router.dismissTo("/");
  };
  const [pass] = useState(() =>
    createArrivedPass(
      { type, secret },
      {
        authorsSeen,
        onDone: (storyId) => {
          if (storyId === null) {
            leave();
          } else {
            router.replace(`/${storyId}`);
          }
        },
      },
    ),
  );
  const state = useStore(pass);

  if (state.type === "asking") {
    return <PersonQuestion type={type} asking={state} onAgree={pass.agree} onLeave={leave} />;
  }
  if (state.type === "failed") {
    return <PassProblem type={type} state={state} onTryAgain={pass.tryAgain} onLeave={leave} />;
  }

  return (
    <SimplePage>
      <YStack role="status" items="center" gap="3.5" pt="24vh">
        <Spinner color="primary" />
        <Paragraph {...noteStyle} color="muted">
          Opening And then…
        </Paragraph>
      </YStack>
    </SimplePage>
  );
}

interface PersonQuestionProps {
  type: ArrivedPass["type"];
  asking: Extract<ArrivedPassState, { type: "asking" }>;
  onAgree: () => void;
  onLeave: () => void;
}

function PersonQuestion({ type, asking, onAgree, onLeave }: PersonQuestionProps) {
  const { person, busy, failure } = asking;
  const { title, storyLead, notes, agree, agreeing } = handoverQuestion(type, person);
  const { opening, openingAuthorId, openingRemoved } = person;

  return (
    <SimplePage
      action={
        <>
          {failure !== null && (
            <Paragraph role="alert" {...noteStyle} {...DOCKED_BUTTON_TEXT} color="error">
              {describeHandoverFailure(failure)}
            </Paragraph>
          )}
          <Button {...primaryButton} aria-busy={busy} onPress={onAgree}>
            <Button.Text {...DOCKED_BUTTON_TEXT} {...buttonTextStyle} color="on-primary">
              {busy ? agreeing : agree}
            </Button.Text>
          </Button>
        </>
      }
      below={
        <YStack items="flex-start">
          <Button {...textButton} disabled={busy} onPress={onLeave}>
            Not now
          </Button>
        </YStack>
      }
    >
      <SaidTitle>{title}</SaidTitle>
      {opening !== null && storyLead !== null && (
        <YStack gap="2">
          <Paragraph {...bodyTextStyle}>{storyLead}</Paragraph>
          <Paragraph
            fontFamily="story"
            fontSize="lg"
            lineHeight="lg"
            color="muted"
            numberOfLines={3}
          >
            <Opening
              text={opening}
              authorId={openingAuthorId ?? undefined}
              isMine={false}
              removed={openingRemoved}
              quoted
            />
          </Paragraph>
          <BlocksLoadFailure hidesText={openingRemoved !== true} />
        </YStack>
      )}
      {notes.map((note) => (
        <Paragraph key={note} {...bodyTextStyle}>
          {note}
        </Paragraph>
      ))}
    </SimplePage>
  );
}

interface PassProblemProps {
  type: ArrivedPass["type"];
  state: Extract<ArrivedPassState, { type: "failed" }>;
  onTryAgain: () => void;
  onLeave: () => void;
}

function PassProblem({ type, state, onTryAgain, onLeave }: PassProblemProps) {
  const { title, help, canTryAgain } = handoverProblem(type, state.failure);

  return (
    <SimplePage
      action={
        canTryAgain ? (
          <Button {...primaryButton} onPress={onTryAgain}>
            <Button.Text {...DOCKED_BUTTON_TEXT} {...buttonTextStyle} color="on-primary">
              Try again
            </Button.Text>
          </Button>
        ) : (
          <Button {...primaryButton} onPress={onLeave}>
            <Button.Text {...DOCKED_BUTTON_TEXT} {...buttonTextStyle} color="on-primary">
              Go to your stories
            </Button.Text>
          </Button>
        )
      }
    >
      <SaidTitle>{title}</SaidTitle>
      <Paragraph {...bodyTextStyle}>
        <TextWithLinks>{help}</TextWithLinks>
      </Paragraph>
    </SimplePage>
  );
}

/** A title that takes the place of a page that was loading, and so is said as it appears. */
function SaidTitle({ children }: { children: string & ReactNode }) {
  const said = useRef(false);

  return (
    <H2
      tabIndex={-1}
      outlineStyle="none"
      ref={(node) => {
        if (node !== null && !said.current) {
          said.current = true;
          focusOrAnnounce(node, children);
        }
      }}
      {...pageTitleStyle}
    >
      {children}
    </H2>
  );
}
