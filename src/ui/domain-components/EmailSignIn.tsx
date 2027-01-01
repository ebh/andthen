import { useSignIn, useSignUp } from "@clerk/expo";
import { useId, useRef, useState, useSyncExternalStore } from "react";
import {
  Button,
  Form,
  H2,
  Input,
  Label,
  Paragraph,
  type TamaguiElement,
  Text,
  XStack,
  YStack,
} from "tamagui";

import {
  CODE_LENGTH,
  MIN_PASSWORD_LENGTH,
  sendNewCode,
  submitStep,
  type CodeFlow,
  type EmailAttempts,
  type EmailSignInFailure,
  type EmailStep,
} from "../../client/services/emailSignIn";
import { createResendWait } from "../../client/services/resendWait";
import { notReadyButton, primaryButton, textButton } from "../shell/buttonStyles";
import { bodyTextStyle, pageTitleStyle } from "../shell/textStyles";
import { useKeepAboveKeyboard } from "../shell/useKeepAboveKeyboard";

interface EmailSignInProps {
  step: EmailStep;
  onStep: (step: EmailStep) => void;
  /** Another way of signing in is under way. */
  disabled: boolean;
  /** A step is being submitted, or a new code is being sent. */
  busy: boolean;
  onBusy: (busy: boolean) => void;
}

/** What the password step says and asks the phone to fill in: a new password, or the account's own. */
const PASSWORD_STEPS = {
  "sign-up": {
    title: "Create your account",
    text: "Choose a password for",
    hint: `At least ${MIN_PASSWORD_LENGTH.toString()} characters.`,
    button: "Continue",
    working: "Checking…",
    autoComplete: "new-password",
  },
  "sign-in": {
    title: "Enter your password",
    text: "Sign in as",
    button: "Sign in",
    working: "Signing in…",
    autoComplete: "current-password",
  },
} as const;

const UNREACHABLE: EmailSignInFailure = {
  type: "failed",
  message: "Couldn’t reach the sign-in service. Try again.",
  isInputWrong: false,
};

/**
 * The store apps' email sign-in: an address, a password if the address is new, then an emailed code.
 * An account that Clerk lets in by password alone is asked for that instead of a code.
 */
export function EmailSignIn({ step, onStep, disabled, busy, onBusy }: EmailSignInProps) {
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<EmailSignInFailure | null>(null);
  const [isResent, setIsResent] = useState(false);
  const [isSendingCode, setIsSendingCode] = useState(false);

  const submit = (): void => {
    if (busy || disabled) {
      return;
    }

    onBusy(true);
    setError(null);
    setIsResent(false);
    void (async () => {
      try {
        const outcome = await submitStep(step, { email, password, code }, { signIn, signUp });
        onStep(outcome.step);
        setError(outcome.error);
      } catch {
        setError(UNREACHABLE);
      }
      onBusy(false);
    })();
  };

  const changeEmail = (): void => {
    onStep({ type: "email" });
    setPassword("");
    setCode("");
    setError(null);
    setIsResent(false);
  };

  // Typing is ignored while the form waits, so that what is shown is what was sent. A read-only
  // field would do it too, but iOS drops the keyboard when the focused field becomes one.
  const typeInto =
    (set: (next: string) => void) =>
    (next: string): void => {
      if (!busy) {
        set(next);
      }
    };

  // A refused code stays to be checked. Once it is full length, the next digit starts a new one.
  const changeCode = (next: string): void => {
    const isTypedAfterRefused =
      error?.isInputWrong === true &&
      code.length >= CODE_LENGTH &&
      next.length > code.length &&
      next.startsWith(code);
    setCode(isTypedAfterRefused ? next.slice(code.length) : next);
    setError(null);
  };

  const shared = { error, busy, isSendingCode, disabled, onSubmit: submit };

  if (step.type === "email") {
    return (
      <StepForm {...shared} button="Continue with email" working="Checking…">
        {(field) => (
          <FieldBox label="Email">
            {(id) => (
              <Input
                {...field}
                id={id}
                aria-label="Email"
                autoComplete="email"
                autoCapitalize="none"
                keyboardType="email-address"
                value={email}
                onChangeText={typeInto(setEmail)}
              />
            )}
          </FieldBox>
        )}
      </StepForm>
    );
  }

  if (step.type === "password") {
    const { autoComplete, title, text, ...form } = PASSWORD_STEPS[step.flow];

    return (
      <YStack gap="6">
        <StepHeading title={title} text={text} email={email.trim()} />
        <StepForm {...shared} {...form}>
          {(field) => (
            <PasswordBox
              field={field}
              autoComplete={autoComplete}
              value={password}
              onChange={typeInto(setPassword)}
            />
          )}
        </StepForm>
        <Button {...textButton} accessible self="flex-start" disabled={busy} onPress={changeEmail}>
          Use a different email
        </Button>
      </YStack>
    );
  }

  const isNew = step.flow === "sign-up";

  return (
    <YStack gap="6">
      <StepHeading
        title="Check your email"
        text={`Enter the ${CODE_LENGTH.toString()}-digit code sent to`}
        email={email.trim()}
      />
      <StepForm
        {...shared}
        {...(isResent && { status: "New code sent. Use the newest one." })}
        button={isNew ? "Create account" : "Sign in"}
        working={isNew ? "Creating account…" : "Signing in…"}
      >
        {(field) => (
          <FieldBox label="Code">
            {(id) => (
              <Input
                {...field}
                id={id}
                aria-label="Code"
                autoComplete="one-time-code"
                autoFocusNative
                keyboardType="number-pad"
                letterSpacing={6}
                value={code}
                onChangeText={typeInto(changeCode)}
              />
            )}
          </FieldBox>
        )}
      </StepForm>
      {/* Stacked: in a row, the countdown's changing width would move "Use a different email"
          under a second press, and that drops the code typed. */}
      <YStack items="flex-start">
        <Paragraph {...bodyTextStyle} color="muted">
          No email? Check your spam folder.
        </Paragraph>
        <NewCode
          flow={step.flow}
          attempts={{ signIn, signUp }}
          disabled={busy}
          onSending={() => {
            onBusy(true);
            setIsSendingCode(true);
            setError(null);
            setIsResent(false);
          }}
          onSettled={(isSent) => {
            if (isSent) {
              setCode("");
              setIsResent(true);
            }
            setIsSendingCode(false);
            onBusy(false);
          }}
        />
        <Button {...textButton} accessible disabled={busy} onPress={changeEmail}>
          Use a different email
        </Button>
      </YStack>
    </YStack>
  );
}

function StepHeading({ title, text, email }: { title: string; text: string; email: string }) {
  return (
    <YStack gap="2">
      <H2 {...pageTitleStyle}>{title}</H2>
      <Paragraph {...bodyTextStyle} color="muted">
        {text}
        {"\n"}
        <Text {...bodyTextStyle} color="color" fontWeight="600">
          {email}
        </Text>
      </Paragraph>
    </YStack>
  );
}

interface StepField {
  size: "xl";
  px: "3";
  minH: number;
  borderColor: "border-color" | "error";
  "aria-invalid": boolean;
  onFocus: () => void;
  onBlur: () => void;
  onSubmitEditing: () => void;
  /** So the keyboard stays up while Clerk answers, and a wrong code can be typed over. */
  blurOnSubmit: false;
}

interface StepFormProps {
  children: (field: StepField) => React.ReactNode;
  error: EmailSignInFailure | null;
  hint?: string;
  /** Said aloud as it appears, in the same held line. */
  status?: string;
  button: string;
  working: string;
  /** The form waits for Clerk. */
  busy: boolean;
  /** What it waits for is a new code rather than this step, so the button does not say `working`. */
  isSendingCode: boolean;
  disabled: boolean;
  onSubmit: () => void;
}

/** One field with its button. A line between them is held for a hint or a short error. */
function StepForm(props: StepFormProps) {
  const { children, error, hint, status, button, working, busy, disabled, onSubmit } = props;
  const isWorking = busy && !props.isSendingCode;
  const form = useRef<TamaguiElement>(null);
  const { onFocus, onBlur, onTargetLayout } = useKeepAboveKeyboard(form);
  const isInputWrong = error?.isInputWrong === true;

  return (
    <Form onSubmit={onSubmit} w="100%">
      <YStack
        ref={form}
        gap="2"
        pb="3"
        onLayout={(event) => {
          onTargetLayout(event, "");
        }}
      >
        {children({
          size: "xl",
          // Text starts near the field's edge, and the field is as tall as the button under it.
          px: "3",
          minH: primaryButton.minH,
          borderColor: isInputWrong ? "error" : "border-color",
          "aria-invalid": isInputWrong,
          onFocus,
          onBlur,
          onSubmitEditing: onSubmit,
          blurOnSubmit: false,
        })}
        <YStack minH="8">
          {error === null ? (
            <Paragraph
              {...bodyTextStyle}
              {...(status !== undefined && { role: "status" })}
              color="muted"
            >
              {status ?? hint}
            </Paragraph>
          ) : (
            <Paragraph {...bodyTextStyle} role="alert" color="error">
              {error.message}
            </Paragraph>
          )}
        </YStack>
        <Form.Trigger asChild>
          <Button
            {...(disabled || props.isSendingCode ? notReadyButton : primaryButton)}
            accessible
            aria-busy={isWorking}
          >
            {isWorking ? working : button}
          </Button>
        </Form.Trigger>
      </YStack>
    </Form>
  );
}

/** `id` ties the label to the field, so a press on the label moves to the field. */
function FieldBox({
  label,
  children,
}: {
  label: string;
  children: (id: string) => React.ReactNode;
}) {
  const id = useId();

  return (
    <YStack gap="2">
      <Label {...bodyTextStyle} htmlFor={id} fontWeight="600">
        {label}
      </Label>
      {children(id)}
    </YStack>
  );
}

interface PasswordBoxProps {
  field: StepField;
  autoComplete: "new-password" | "current-password";
  value: string;
  onChange: (password: string) => void;
}

function PasswordBox({ field, autoComplete, value, onChange }: PasswordBoxProps) {
  const [isShown, setIsShown] = useState(false);
  const id = useId();

  return (
    <YStack gap="2">
      <Label {...bodyTextStyle} htmlFor={id} fontWeight="600">
        Password
      </Label>
      <XStack position="relative">
        <Input
          {...field}
          id={id}
          flex={1}
          pr="20"
          aria-label="Password"
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          autoFocusNative
          secureTextEntry={!isShown}
          value={value}
          onChangeText={onChange}
        />
        <Button
          {...textButton}
          accessible
          position="absolute"
          t={0}
          b={0}
          r="4"
          aria-label={isShown ? "Hide password" : "Show password"}
          onPress={() => {
            setIsShown(!isShown);
          }}
        >
          {isShown ? "Hide" : "Show"}
        </Button>
      </XStack>
    </YStack>
  );
}

interface NewCodeProps {
  flow: CodeFlow;
  attempts: EmailAttempts;
  disabled: boolean;
  onSending: () => void;
  onSettled: (isSent: boolean) => void;
}

function NewCode({ flow, attempts, disabled, onSending, onSettled }: NewCodeProps) {
  const [wait] = useState(() => createResendWait());
  const secondsLeft = useSyncExternalStore(wait.subscribe, wait.getSnapshot);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = (): void => {
    setSending(true);
    setError(null);
    onSending();
    void (async () => {
      let isSent = false;
      try {
        const outcome = await sendNewCode(flow, attempts);
        if (outcome.type === "failed") {
          setError(outcome.message);
        } else {
          wait.restart();
          isSent = true;
        }
      } catch {
        setError(UNREACHABLE.message);
      }
      setSending(false);
      onSettled(isSent);
    })();
  };

  return (
    <YStack items="flex-start">
      {/* The countdown is read while it waits, so it is muted rather than faded. */}
      <Button
        {...textButton}
        color={secondsLeft > 0 ? "muted" : "primary"}
        accessible
        {...(secondsLeft > 0 && { opacity: 1 })}
        disabled={disabled || sending || secondsLeft > 0}
        onPress={send}
      >
        {newCodeLabel(sending, secondsLeft)}
      </Button>
      {/* Two lines, which the longest of these errors takes on a phone. */}
      <YStack minH="12">
        {error !== null && (
          <Paragraph {...bodyTextStyle} role="alert" color="error">
            {error}
          </Paragraph>
        )}
      </YStack>
    </YStack>
  );
}

function newCodeLabel(sending: boolean, secondsLeft: number): string {
  if (sending) {
    return "Sending…";
  }

  return secondsLeft > 0 ? `Send a new code in ${secondsLeft.toString()}s` : "Send a new code";
}
