import { useRef, useState, type ReactNode } from "react";
import { Keyboard } from "react-native";
import { Button, H2, Paragraph, XStack, YStack, isWeb, type TamaguiElement } from "tamagui";

import { useIgnoreEarlyPress } from "../../client/hooks/useIgnoreEarlyPress";
import type { TermsOfServiceRequest } from "../../client/hooks/useTermsOfService";
import { useLatestCall } from "../../client/hooks/useLatestCall";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { focusOrAnnounce } from "../../client/platform/platformFocus";
import { useSystemBackCloses } from "../../client/platform/platformSystemBack";
import {
  DOCKED_BUTTON_TEXT,
  buttonTextStyle,
  primaryButton,
  quietButton,
} from "../shell/buttonStyles";
import { LegalLink } from "../shell/LegalLink";
import { SimplePage } from "../shell/SimplePage";
import { bodyTextStyle, noteStyle, pageTitleStyle } from "../shell/textStyles";
import { TermsChangedAction } from "./TermsChangedAction";

/** What was being done when the terms were asked for. */
export type TermsAction = "start" | "join" | "rejoin" | "passage";

interface TermsOfServiceGateProps {
  terms: TermsOfServiceRequest;
  action: TermsAction;
  /** Sends again what was refused. */
  onAgreed: () => void;
  /** The page that asks. It stays mounted under the terms page, so nothing typed on it is lost. */
  children: ReactNode;
}

const TITLE = "Terms of service";

// Why the page appeared, on each side of its link to the terms.
const WHY: { [action in TermsAction]: { before: string; after: string } } = {
  start: {
    before: "Before your story starts, you need to agree to the ",
    after: ". Your opening is kept.",
  },
  join: { before: "Before you join, you need to agree to the ", after: "." },
  rejoin: { before: "Before you rejoin, you need to agree to the ", after: "." },
  passage: {
    before: "Before your passage is added, you need to agree to the ",
    after: ". It’s kept, and is added when you agree.",
  },
};

/** Draws the terms of service over a page while a write of its is waiting for them. */
export function TermsOfServiceGate({ terms, action, onAgreed, children }: TermsOfServiceGateProps) {
  const { asking } = terms;
  const page = useRef<TamaguiElement>(null);
  // The answer can come renders after the press, and must send what the page holds by then.
  const resend = useLatestCall(() => {
    // Nothing is sent for a page that has gone.
    if (page.current !== null) {
      onAgreed();
    }
  });
  useSystemBackCloses(asking, terms.back);

  return (
    <YStack ref={page} flex={1} position="relative">
      <YStack
        flex={1}
        {...(isWeb ? { inert: asking } : { "aria-hidden": asking })}
        // A phone's browser lays a page out again when it is hidden, and would lose its place.
        opacity={asking ? 0 : 1}
      >
        {children}
      </YStack>
      {asking && (
        <YStack position="absolute" t={0} b={0} l={0} r={0} z={40} bg="background">
          <TermsOfServicePage terms={terms} action={action} onAgreed={resend} />
        </YStack>
      )}
    </YStack>
  );
}

function TermsOfServicePage({
  terms,
  action,
  onAgreed,
}: Omit<TermsOfServiceGateProps, "children">) {
  const { before, after } = WHY[action];

  const phone = useStoryLayout().kind === "phone";

  return (
    <SimplePage
      title={TITLE}
      action={
        terms.outdated ? (
          phone ? (
            <>
              <TermsChangedAction />
              <BackButton centred onPress={terms.back} />
            </>
          ) : (
            <TermsChangedAction beside={<BackButton centred={false} onPress={terms.back} />} />
          )
        ) : (
          <TermsButtons terms={terms} onAgreed={onAgreed} />
        )
      }
    >
      <H2
        ref={sayTermsOpened}
        tabIndex={-1}
        outlineStyle="none"
        {...pageTitleStyle}
        // Any larger and iOS breaks a word of it in two.
        maxFontSizeMultiplier={2}
      >
        {TITLE}
      </H2>
      <Paragraph {...bodyTextStyle}>
        {before}
        <LegalLink id="terms-of-service" label="terms of service" inline />
        {after}
      </Paragraph>
      <Paragraph {...bodyTextStyle}>
        There is no tolerance for objectionable content or abusive users.
      </Paragraph>
      <Paragraph {...bodyTextStyle}>
        You must be at least 16. By agreeing, you confirm that you are.
      </Paragraph>
      <Paragraph {...noteStyle} color="muted">
        The <LegalLink id="privacy-policy" label="privacy policy" inline /> says what is stored
        about you.
      </Paragraph>
    </SimplePage>
  );
}

function TermsButtons({ terms, onAgreed }: { terms: TermsOfServiceRequest; onAgreed: () => void }) {
  const { agreeing, error, agree, back } = terms;
  const phone = useStoryLayout().kind === "phone";
  const [labelWidth, setLabelWidth] = useState(0);
  const ignoreEarly = useIgnoreEarlyPress();

  const buttons = (
    <>
      <Button
        {...primaryButton}
        aria-busy={agreeing}
        onPress={ignoreEarly(() => {
          agree(onAgreed);
        })}
      >
        <YStack
          items="center"
          // "Agreeing…" is shorter, and "Back" beside it would move under the pointer.
          minW={agreeing ? labelWidth : 0}
          onLayout={(event) => {
            if (!agreeing) {
              setLabelWidth(event.nativeEvent.layout.width);
            }
          }}
        >
          <Button.Text {...DOCKED_BUTTON_TEXT} {...buttonTextStyle} color="on-primary">
            {agreeing ? "Agreeing…" : "Agree and continue"}
          </Button.Text>
        </YStack>
      </Button>
      <BackButton centred={phone} onPress={back} />
    </>
  );

  return (
    <>
      {error !== null && (
        <Paragraph role="alert" {...noteStyle} {...DOCKED_BUTTON_TEXT} color="error">
          {error}
        </Paragraph>
      )}
      {/* On a phone "Back" goes below, so that a second tap in the same place can't agree. */}
      {phone ? (
        <YStack gap="2" w="100%">
          {buttons}
        </YStack>
      ) : (
        <XStack gap="3" items="center" flexWrap="wrap">
          {buttons}
        </XStack>
      )}
    </>
  );
}

function BackButton({ centred, onPress }: { centred: boolean; onPress: () => void }) {
  const ignoreEarly = useIgnoreEarlyPress();

  return (
    <Button {...quietButton} {...(centred && { self: "center" })} onPress={ignoreEarly(onPress)}>
      <Button.Text {...DOCKED_BUTTON_TEXT} {...buttonTextStyle} color="primary">
        Back
      </Button.Text>
    </Button>
  );
}

// Outside the component, so that it runs once and not on each render.
function sayTermsOpened(heading: unknown): void {
  if (heading !== null) {
    Keyboard.dismiss();
  }
  focusOrAnnounce(heading, TITLE);
}
