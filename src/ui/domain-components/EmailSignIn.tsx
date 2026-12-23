import { useSignIn, useSignUp } from "@clerk/expo";
import { useId, useState } from "react";
import { Button, Form, Input, Label, Paragraph, YStack } from "tamagui";

import { MIN_PASSWORD_LENGTH, submitStep, type EmailStep } from "../../client/services/emailSignIn";

export function EmailSignIn() {
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const emailId = useId();
  const passwordId = useId();
  const codeId = useId();
  const [step, setStep] = useState<EmailStep>({ type: "email" });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = (): void => {
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        const outcome = await submitStep(step, { email, password, code }, { signIn, signUp });
        setStep(outcome.step);
        setError(outcome.error?.message ?? null);
      } catch {
        setError("Couldn’t reach the sign-in service. Try again.");
      }
      setBusy(false);
    })();
  };

  return (
    <Form onSubmit={submit} gap="3" w="100%">
      {step.type === "email" && (
        <YStack gap="2">
          <Label htmlFor={emailId}>Email</Label>
          <Input
            id={emailId}
            size="xl"
            aria-label="Email"
            autoComplete="email"
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
          />
        </YStack>
      )}
      {step.type === "password" && (
        <YStack gap="2">
          <Paragraph>
            There is no account for {email.trim()} yet. Choose a password to make one.
          </Paragraph>
          <Label htmlFor={passwordId}>Password</Label>
          <Input
            id={passwordId}
            size="xl"
            aria-label="Password"
            autoComplete="new-password"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
          />
          <Paragraph color="muted">At least {MIN_PASSWORD_LENGTH.toString()} characters.</Paragraph>
        </YStack>
      )}
      {step.type === "code" && (
        <YStack gap="2">
          <Paragraph>Enter the code sent to {email.trim()}.</Paragraph>
          <Label htmlFor={codeId}>Code</Label>
          <Input
            id={codeId}
            size="xl"
            aria-label="Code"
            autoComplete="one-time-code"
            keyboardType="number-pad"
            value={code}
            onChangeText={setCode}
          />
        </YStack>
      )}
      <Form.Trigger asChild>
        <Button size="xl" theme="brand" disabled={busy}>
          {busy ? BUSY_LABELS[step.type] : BUTTON_LABELS[step.type]}
        </Button>
      </Form.Trigger>
      <Paragraph role="alert" minH="6" color="error">
        {error}
      </Paragraph>
    </Form>
  );
}

const BUTTON_LABELS = {
  email: "Continue",
  password: "Create account",
  code: "Sign in",
} as const;

const BUSY_LABELS = {
  email: "Checking…",
  password: "Creating account…",
  code: "Signing in…",
} as const;
