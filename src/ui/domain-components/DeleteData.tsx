import { useClerk, useUser } from "@clerk/expo";
import { useNavigation, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Button, Paragraph, YStack, isWeb, type TamaguiElement } from "tamagui";

import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useStore } from "../../client/hooks/useStore";
import { deleteDataView } from "../../client/logic/deleteDataView";
import { focusIfLost, showInList } from "../../client/platform/platformFocus";
import { dataDeletion } from "../../client/services/dataDeletion";
import { createHeldData } from "../../client/services/heldData";
import { onScreenReturn } from "../../client/services/screenReturn";
import { gaveUpOnSignInState } from "../../client/services/sessionToken";
import { useTurnAlerts } from "../../client/services/turnAlerts";
import { textButton } from "../shell/buttonStyles";
import { usePageBarRoom } from "../shell/PageBar";
import { Question } from "../shell/Question";
import { noteStyle } from "../shell/textStyles";
import { AppleSteps } from "./AppleSteps";

// What can't be undone comes first: the largest text of a phone leaves an alert room for little more.
const DESCRIPTION =
  "This can’t be undone. You’ll leave every story, and your passages will disappear from them. Reports by you or about your passages may be kept.";

interface DeleteDataProps {
  /** Whether what is above has loaded, so that this place has stopped moving down the page. */
  settled: boolean;
}

/**
 * Where the home page offers to delete the user's account, or what is held of someone who has none.
 * Nothing shows for someone we hold nothing about.
 */
export function DeleteData({ settled }: DeleteDataProps) {
  const navigation = useNavigation();
  const router = useRouter();
  const clerk = useClerk();
  const { isLoaded, isSignedIn, end } = useAccountSession();
  const { user } = useUser();
  const { forget } = useTurnAlerts();
  const [held] = useState(() => createHeldData((listener) => onScreenReturn(navigation, listener)));
  const holdsData = useStore(held);
  const deletion = useStore(dataDeletion);
  // Whom the open question was put to, as null stands for someone with no account.
  const [askedOf, setAskedOf] = useState<{ userId: string | null } | null>(null);
  const [signInFailed, setSignInFailed] = useState(false);
  const button = useRef<TamaguiElement>(null);
  const place = useRef<TamaguiElement>(null);
  const barRoom = usePageBarRoom(false);
  // A message pushes the button down, and a page rebuilt as a session ends opens at its top with
  // focus nowhere. Showing the whole place shows its end when it fits the window, and its message
  // when it does not. One function for good, so that it runs as the marker comes and not on each render.
  const [bringIntoView] = useState(() => (marker: unknown) => {
    if (marker !== null && !dataDeletion.wasLeft()) {
      showInList(place.current);
      focusIfLost(() => button.current);
    }
  });
  const account = isSignedIn === true;
  const userId = account ? (clerk.user?.id ?? null) : null;
  const view = deleteDataView(deletion, {
    known: isLoaded || gaveUpOnSignInState(),
    account,
    userId,
    holdsData,
  });

  // The question names what will be deleted, so it goes when someone else is there.
  if (askedOf !== null && askedOf.userId !== userId) {
    setAskedOf(null);
  }

  if (view === null) {
    return null;
  }

  const agree = account ? "Delete my account" : "Delete my data";

  const run = (): void => {
    void dataDeletion.run({
      account,
      userId,
      apple: user?.externalAccounts.some(({ provider }) => provider === "apple") === true,
      signedInUserId: () => clerk.user?.id ?? null,
      forgetAlerts: forget,
      // The account has gone, so its session goes from here even if Clerk's server can't be asked.
      // Without a callback Clerk opens the home page.
      signOut: () => clerk.signOut(() => undefined).catch(() => clerk.setActive({ session: null })),
      recheckAccount: async () => {
        await clerk.user?.reload();
      },
    });
  };
  const signIn = (): void => {
    setSignInFailed(false);
    void (async () => {
      try {
        // The server refused a session that is still here. The sign-in page would take it for a
        // finished sign-in and come straight back.
        if (account) {
          await end();
        }
        router.push("/sign-in");
      } catch {
        setSignInFailed(true);
      }
    })();
  };
  const onPress = {
    ask: () => {
      setAskedOf({ userId });
    },
    retry: run,
    signIn,
    none: () => undefined,
  }[view.press];

  const showsMessage = view.message !== null || signInFailed;

  return (
    <YStack items="flex-start" {...(showsMessage && { mt: "2" })}>
      {/* The message and its button alone, so that both are in view when the steps below are long. */}
      <YStack
        ref={place}
        items="flex-start"
        {...(showsMessage && { gap: "1" })}
        // The page bar lies over the top of a browser's window.
        {...(isWeb && { style: { scrollMarginTop: barRoom } })}
      >
        <Paragraph role="alert" {...noteStyle} color="error">
          {signInFailed ? "Couldn’t reach the sign-in service. Try again." : view.message}
        </Paragraph>
        {/* One button through every state, so that focus stays on it. */}
        <Button ref={button} {...textButton} aria-busy={view.busy} onPress={onPress}>
          {view.label}
        </Button>
      </YStack>
      {/* Comes anew with each message, once the page has stopped moving. */}
      {view.message !== null && settled && <YStack ref={bringIntoView} />}
      {view.appleSteps && <AppleSteps accountDeleted={false} />}
      <Question
        open={askedOf?.userId === userId || (deletion.type === "signedInMeanwhile" && account)}
        title={account ? "Delete your account?" : "Delete your data?"}
        description={account ? DESCRIPTION : `${DESCRIPTION} This covers this device only.`}
        agree={agree}
        destructive
        returnFocusTo={() => button.current}
        onAgree={() => {
          setAskedOf(null);
          run();
        }}
        onCancel={() => {
          setAskedOf(null);
          if (deletion.type === "signedInMeanwhile") {
            dataDeletion.finish();
          }
        }}
      />
    </YStack>
  );
}
