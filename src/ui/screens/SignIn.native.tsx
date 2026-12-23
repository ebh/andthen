import { useSSO } from "@clerk/expo/experimental";
import { useState } from "react";
import { Anchor, H2, Paragraph, Separator, XStack, YStack } from "tamagui";

import { storeAppConnection } from "../../client/platform/storeAppConnection";
import type { EmailStep } from "../../client/services/emailSignIn";
import { signInWithGoogle } from "../../client/services/googleSignIn";
import { EmailSignIn } from "../domain-components/EmailSignIn";
import { GoogleSignInButton } from "../domain-components/GoogleSignInButton";
import { bodyTextStyle, pageTitleStyle } from "../shell/textStyles";
import { useScrollPageToTop } from "../shell/useScrollPageToTop";
import { ACCOUNT_IS_OPTIONAL, EMAIL_STAYS_PRIVATE, SignInPage } from "./SignInPage";

/** The store apps' `/sign-in`: Clerk's prebuilt form is web-only, so it holds our own. */
export function SignIn() {
  return <SignInPage form={<SignInForm />} />;
}

function SignInForm() {
  const { startSSOFlow } = useSSO();
  const [step, setStep] = useState<EmailStep>({ type: "email" });
  const [busyWith, setBusyWith] = useState<"email" | "google" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scrollToTop = useScrollPageToTop();

  const showStep = (next: EmailStep): void => {
    setStep(next);
    if (next.type !== step.type) {
      scrollToTop();
    }
  };

  const email = (
    <EmailSignIn
      step={step}
      onStep={showStep}
      disabled={busyWith === "google"}
      busy={busyWith === "email"}
      onBusy={(isBusy) => {
        setBusyWith(isBusy ? "email" : null);
        setError(null);
      }}
    />
  );
  const isStart = step.type === "email";

  const continueWithGoogle = (): void => {
    setBusyWith("google");
    setError(null);
    void (async () => {
      const outcome = await signInWithGoogle(startSSOFlow);
      setError(outcome.type === "failed" ? outcome.message : null);
      setBusyWith(null);
    })();
  };

  return (
    <YStack>
      {isStart && (
        <YStack>
          <H2 {...pageTitleStyle}>Keep your stories</H2>
          <Paragraph {...bodyTextStyle} color="muted" mt="2" mb="6">
            Sign in to open them on any device. New here? Continue and you’ll get an account.
          </Paragraph>
          <GoogleSignInButton
            disabled={busyWith !== null}
            busy={busyWith === "google"}
            onPress={continueWithGoogle}
          />
          <YStack minH="8" pt="1">
            {busyWith === "google" && (
              <Paragraph {...bodyTextStyle} role="status" color="muted">
                Waiting for Google…
              </Paragraph>
            )}
            {error !== null && (
              <Paragraph {...bodyTextStyle} role="alert" color="error">
                {error}
              </Paragraph>
            )}
          </YStack>
          <XStack items="center" gap="4" mb="2">
            <Separator borderColor="soft" />
            <Paragraph {...bodyTextStyle} color="muted">
              or
            </Paragraph>
            <Separator borderColor="soft" />
          </XStack>
        </YStack>
      )}
      {email}
      {isStart && <About />}
    </YStack>
  );
}

function About() {
  return (
    <YStack mt="3" pt="5" gap="1" borderTopWidth={1} borderColor="soft">
      <Paragraph {...bodyTextStyle} color="muted">
        {ACCOUNT_IS_OPTIONAL} {EMAIL_STAYS_PRIVATE}
      </Paragraph>
      <XStack gap="5" flexWrap="wrap">
        <LegalLink path="/legal/privacy-policy" label="Privacy policy" />
        <LegalLink path="/legal/terms-of-service" label="Terms of service" />
      </XStack>
    </YStack>
  );
}

/** The Worker serves the legal pages, so the app opens them in the browser. */
function LegalLink({ path, label }: { path: string; label: string }) {
  return (
    <Anchor
      {...bodyTextStyle}
      href={`${storeAppConnection?.origin ?? ""}${path}`}
      color="primary"
      textDecorationLine="underline"
      py="3"
    >
      {label}
    </Anchor>
  );
}
