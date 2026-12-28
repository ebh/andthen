import { SignIn as ClerkSignIn } from "@clerk/expo/web";
import { useSyncExternalStore } from "react";
import { useColorScheme } from "react-native";
import { H2, Paragraph, useTheme, YStack } from "tamagui";

import { useAfterSignIn } from "../../client/hooks/useAfterSignIn";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { providerButtonColours } from "../../client/logic/providerButtonColours";
import { themeNameFor } from "../../client/logic/themeName";
import {
  currentClerkFormStep,
  followClerkFormStep,
  type ClerkFormStep,
} from "../../client/services/clerkFormStep";
import { primaryButton } from "../shell/buttonStyles";
import { Wordmark } from "../shell/Wordmark";
import { bodyTextStyle, pageTitleStyle, sectionTitleStyle } from "../shell/textStyles";
import { ACCOUNT_IS_OPTIONAL, EMAIL_STAYS_PRIVATE, SignInPage } from "./SignInPage";

/**
 * `/sign-in` on the web: Clerk's own sign-in and sign-up form. `SignIn.native.tsx` beside this
 * file takes over in the store apps.
 */
export function SignIn() {
  const isPhone = useStoryLayout().kind === "phone";
  const step = useSyncExternalStore(followClerkFormStep, currentClerkFormStep);
  const appearance = useClerkAppearance();
  const { clerkReturnPath } = useAfterSignIn();

  return (
    <SignInPage
      aside={<Aside isPhone={isPhone} step={step} />}
      form={
        <YStack gap="6">
          <ClerkSignIn
            routing="hash"
            withSignUp
            fallbackRedirectUrl={clerkReturnPath}
            signUpFallbackRedirectUrl={clerkReturnPath}
            appearance={appearance}
          />
          {isPhone && step === "start" && (
            <Paragraph
              {...bodyTextStyle}
              color="muted"
              pt="5"
              borderTopWidth={1}
              borderColor="soft"
            >
              {ACCOUNT_IS_OPTIONAL} {EMAIL_STAYS_PRIVATE}
            </Paragraph>
          )}
        </YStack>
      }
    />
  );
}

/** The app's name, and on a tablet or a desk what helps with the step the form is on. */
function Aside({ isPhone, step }: { isPhone: boolean; step: ClerkFormStep }) {
  if (isPhone) {
    return (
      <YStack px="5" pt="5" pb="3" items="center">
        {/* In the form's column, which a phone on its side centres. */}
        <YStack maxW="narrow" w="100%">
          <Wordmark />
        </YStack>
      </YStack>
    );
  }

  return (
    <YStack
      theme="level2"
      bg="background"
      w="38%"
      px="8"
      py="10"
      borderRightWidth={1}
      borderColor="soft"
    >
      <YStack maxW="80" w="100%" self="center">
        <Wordmark />
        <H2
          {...sectionTitleStyle}
          fontFamily="story"
          fontWeight="400"
          mt="16"
          mb="10"
          whiteSpace="pre-line"
        >
          {"Write it together,\none turn at a\u00A0time."}
        </H2>
        {ASIDE_NOTES[step].map((note) => (
          <YStack key={note.title} py="4" borderTopWidth={1} borderColor="border-color">
            <Paragraph {...bodyTextStyle} fontWeight="600">
              {note.title}
            </Paragraph>
            <Paragraph {...bodyTextStyle} color="muted">
              {note.text}
            </Paragraph>
          </YStack>
        ))}
      </YStack>
    </YStack>
  );
}

const ASIDE_NOTES: Record<ClerkFormStep, readonly { title: string; text: string }[]> = {
  start: [
    { title: "Your email stays private", text: EMAIL_STAYS_PRIVATE },
    { title: "An account is optional", text: "You can write in a story without signing in." },
  ],
  password: [
    {
      title: "Choosing a password",
      text: "Use at least 15 characters. A few words you’ll remember work well.",
    },
  ],
  // Clerk's `factor-one` step asks for a password from accounts that prefer one, under the same
  // address, so this note has to read well beside a password field too.
  code: [{ title: "Waiting for a code?", text: "Check your spam folder, or send a new one." }],
  other: [],
};

// Clerk draws its form with its own CSS, so it takes values rather than our theme keys. Each
// colour is the value of a theme role, so light and dark follow the app. `colorBorder` is the text
// colour, not our border role, because Clerk draws its borders at a fixed 11% opacity of it. The
// fields and provider buttons set their own border, which has to reach 3:1. Clerk's own rules
// outrank a plain override of a border or a shadow, so those repeat `&` until they win.
function useClerkAppearance() {
  const theme = useTheme();
  const { apple, google } = providerButtonColours[themeNameFor(useColorScheme())];
  const focusRing = { outline: `2px solid ${theme.primary.val}`, outlineOffset: 2 };
  const button = {
    minHeight: primaryButton.minH,
    borderRadius: primaryButton.rounded,
    fontSize: primaryButton.fontSize,
    fontWeight: primaryButton.fontWeight,
    "&&:focus-visible": focusRing,
  };
  const field = {
    minHeight: primaryButton.minH,
    borderRadius: primaryButton.rounded,
    fontSize: 16,
    "&&": { border: `1px solid ${theme["border-color"].val}`, boxShadow: "none" },
    "&&[aria-invalid=true]": { borderColor: theme.error.val },
    "&&:focus": focusRing,
  };
  const text = { fontSize: 16, lineHeight: "24px" };
  const leftAligned = { justifyContent: "flex-start" };

  return {
    options: {
      elevation: "flush",
      termsPageUrl: "/legal/terms-of-service",
      privacyPageUrl: "/legal/privacy-policy",
    },
    variables: {
      colorBackground: theme.background.val,
      colorForeground: theme.color.val,
      colorMutedForeground: theme.muted.val,
      colorNeutral: theme.color.val,
      colorPrimary: theme.primary.val,
      colorPrimaryForeground: theme["on-primary"].val,
      colorDanger: theme.error.val,
      colorBorder: theme.color.val,
      colorInput: theme.background.val,
      colorInputForeground: theme.color.val,
      fontFamily: "Inter_400Regular, system-ui, sans-serif",
    },
    elements: {
      rootBox: { width: "100%" },
      cardBox: { width: "100%", maxWidth: "100%" },
      header: { textAlign: "left" },
      headerTitle: {
        fontSize: 30,
        lineHeight: "36px",
        fontWeight: pageTitleStyle.fontWeight,
        textAlign: "left",
      },
      headerSubtitle: { ...text, textAlign: "left" },
      identityPreview: { maxWidth: "100%", ...leftAligned },
      identityPreviewText: {
        ...text,
        color: theme.color.val,
        fontWeight: 600,
        minWidth: 0,
        whiteSpace: "normal",
        overflowWrap: "anywhere",
      },
      socialButtons: { display: "flex", flexDirection: "column", gap: 12 },
      socialButtonsBlockButton__apple: { ...button, ...providerBox(apple) },
      socialButtonsBlockButton__google: { ...button, ...providerBox(google) },
      socialButtonsBlockButtonText: { fontSize: 16, fontWeight: 600, color: "inherit" },
      // Clerk paints Apple's one-colour mark as a mask, so its background is the mark's colour.
      socialButtonsProviderIcon__apple: { backgroundColor: apple.text },
      dividerText: text,
      formFieldLabel: { ...text, fontWeight: 600 },
      formFieldInput: { ...field, textAlign: "left" },
      formFieldErrorText: text,
      otpCodeField: { width: "100%" },
      // Six boxes share the line and stop growing at 48px, so they also fit the narrowest phone.
      // Clerk draws each box as a `div` with its own halo, so the focus ring is asked for by name.
      otpCodeFieldInputs: { width: "100%" },
      otpCodeFieldInput: {
        ...field,
        "&&": { ...field["&&"], flex: "1 1 0", width: "auto", minWidth: 0, maxWidth: 48 },
        "&&&&": { boxShadow: "none" },
        "&&&&[data-focus-within=true]": focusRing,
      },
      otpCodeFieldErrorText: { ...text, ...leftAligned, width: "100%" },
      // Read while it counts down, so muted rather than faded.
      formResendCodeLink: {
        fontSize: 15,
        alignSelf: "flex-start",
        "&&:disabled": { color: theme.muted.val, opacity: 1 },
      },
      formButtonPrimary: {
        ...button,
        // Clerk's shadow includes a 1px ring, which makes the button wider than the fields.
        "&&&, &&&:hover, &&&:focus, &&&:active": { boxShadow: "none" },
        "&&::after": { display: "none" },
      },
      buttonArrowIcon: { display: "none" },
      footerAction: { margin: 0, alignSelf: "flex-start" },
      footerActionText: text,
      footerActionLink: { ...text, fontWeight: 600 },
      footerPagesLink: {
        fontSize: 14,
        color: theme.primary.val,
        textDecoration: "underline",
        textUnderlineOffset: 3,
      },
    },
  } as const;
}

function providerBox({ fill, text, border }: { fill: string; text: string; border: string }) {
  return {
    color: text,
    "&&": {
      backgroundColor: fill,
      border: `1px solid ${border}`,
      boxShadow: "none",
    },
    "&&:hover, &&:focus, &&:active": { backgroundColor: fill, color: text },
  };
}
