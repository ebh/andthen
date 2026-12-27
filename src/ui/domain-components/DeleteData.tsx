import { useClerk, useUser } from "@clerk/expo";
import { useNavigation, useRouter } from "expo-router";
import { useRef, useState, type RefObject } from "react";
import { isWeb, type TamaguiElement } from "tamagui";

import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useStore } from "../../client/hooks/useStore";
import { APPLE_HELP, APPLE_STEPS, APPLE_STEPS_TITLE } from "../../client/logic/appleSteps";
import {
  deleteDataView,
  deletionOutcome,
  type DeleteDataView,
} from "../../client/logic/deleteDataView";
import { announce } from "../../client/platform/platformAnnounce";
import { updateThen } from "../../client/platform/platformCommit";
import { showInList } from "../../client/platform/platformFocus";
import { dataDeletion } from "../../client/services/dataDeletion";
import { createHeldData } from "../../client/services/heldData";
import { onScreenReturn } from "../../client/services/screenReturn";
import { signInWaitRanOut } from "../../client/services/signInWait";
import { signOut } from "../../client/services/signOut";
import { useTurnAlerts } from "../../client/services/turnAlerts";
import { Question } from "../shell/Question";
import { SettingsGroup, SettingsWebLink } from "../shell/SettingsPage";

// What can't be undone comes first: the largest text of a phone leaves an alert room for little more.
const DESCRIPTION =
  "This can’t be undone. You’ll leave every story, and your passages will disappear from them. Reports by you or about your passages may be kept.";

const SIGN_IN_FAILED = "Couldn’t reach the sign-in service. Try again.";

interface DeleteData {
  view: DeleteDataView | null;
  button: RefObject<TamaguiElement | null>;
  act: () => Promise<string | null>;
  question: { account: boolean; open: boolean; agree: () => void; cancel: () => void };
  failure: { open: boolean; agree: () => void; cancel: () => void };
}

/**
 * The deletion of the user's account, or of what is held of someone who has none. The settings page
 * shows it as a group among its others, and asks its question from beside them: the store app's list
 * takes nothing but rows.
 */
export function useDeleteData(): DeleteData {
  const navigation = useNavigation();
  const router = useRouter();
  const clerk = useClerk();
  const { isLoaded, isSignedIn, end } = useAccountSession();
  const { user } = useUser();
  const { forget } = useTurnAlerts();
  const [held] = useState(() => createHeldData((listener) => onScreenReturn(navigation, listener)));
  const holdsData = useStore(held);
  const waitRanOut = useStore(signInWaitRanOut);
  const deletion = useStore(dataDeletion);
  const signingOut = useStore(signOut).type === "signingOut";
  // Whom the open question was put to, as null stands for someone with no account.
  const [askedOf, setAskedOf] = useState<{ userId: string | null } | null>(null);
  const [signInFailed, setSignInFailed] = useState(false);
  // Someone who left the settings after a failure showed has read it.
  const [failureRead, setFailureRead] = useState(() => dataDeletion.wasLeft());
  const button = useRef<TamaguiElement>(null);
  const account = isSignedIn === true;
  const userId = account ? (clerk.user?.id ?? null) : null;
  const view = deleteDataView(deletion, {
    known: isLoaded || waitRanOut,
    account,
    userId,
    holdsData,
  });

  // The next failure is a new one to read.
  const hasFailed = view !== null && view.alert !== null;
  if (failureRead && !hasFailed) {
    setFailureRead(false);
  }

  // The question names what will be deleted, so it goes when someone else is there.
  if (askedOf !== null && askedOf.userId !== userId) {
    setAskedOf(null);
  }

  const run = async (): Promise<void> => {
    await dataDeletion.run({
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
    // On the web the words are in a live region, which is read as they come up. On the settings page
    // the store apps' alert is read out, and so is that a deletion is done.
    const outcome = dataDeletion.endedUnseen.getSnapshot()
      ? deletionOutcome(dataDeletion.getSnapshot())
      : null;
    if (!isWeb && outcome !== null) {
      announce(outcome.text);
    }
    // Words that say what went wrong make the group taller, and it is the last on the page.
    updateThen(
      () => undefined,
      () => {
        showInList(shownGroup);
      },
    );
  };

  const signIn = async (): Promise<string | null> => {
    setSignInFailed(false);
    try {
      // The server refused a session that is still here. The sign-in page would take it for a
      // finished sign-in and come straight back.
      if (account) {
        await end();
      }
      // Not once they have gone to another page.
      if (navigation.isFocused()) {
        router.push("/sign-in");
      }

      return null;
    } catch {
      setSignInFailed(true);

      return SIGN_IN_FAILED;
    }
  };

  const act = async (): Promise<string | null> => {
    switch (view?.press) {
      case "ask": {
        setAskedOf({ userId });
        return null;
      }
      case "retry": {
        await run();
        return null;
      }
      case "signIn": {
        return signIn();
      }
      default: {
        return null;
      }
    }
  };

  return {
    view:
      view === null
        ? null
        : {
            ...view,
            content: {
              ...view.content,
              // Signing out ends the session that a deletion would need.
              action: view.content.action && { ...view.content.action, disabled: signingOut },
              ...(signInFailed && view.press === "signIn" && { problem: SIGN_IN_FAILED }),
            },
            alert: view.alert && {
              ...view.alert,
              ...(signInFailed && view.press === "signIn" && { description: SIGN_IN_FAILED }),
            },
          },
    button,
    act,
    question: {
      account,
      open: askedOf?.userId === userId || (deletion.type === "signedInMeanwhile" && account),
      agree: () => {
        setAskedOf(null);
        void run();
      },
      cancel: () => {
        setAskedOf(null);
        if (deletion.type === "signedInMeanwhile") {
          dataDeletion.finish();
        }
      },
    },
    failure: {
      // The store app's list can't be scrolled to the words under its last row.
      open: !isWeb && hasFailed && !failureRead,
      agree: () => {
        setFailureRead(true);
        void (async () => {
          const problem = await act();
          if (problem !== null) {
            setFailureRead(false);
          }
        })();
      },
      cancel: () => {
        setFailureRead(true);
      },
    },
  };
}

// The one on the page now. A deletion can end on another visit to it than the one that started it.
let shownGroup: TamaguiElement | null = null;

// Outside the component, so that it runs as the group comes and goes and not on each render.
function noteGroup(group: TamaguiElement | null): void {
  shownGroup = group;
  // Whoever comes from the home page to see what went wrong finds it at the foot of this one.
  if (dataDeletion.endedUnseen.getSnapshot()) {
    showInList(group);
  }
}

/** The group of the settings that offers to delete. Nothing shows for someone we hold nothing about. */
export function DeleteDataGroup({ deleteData }: { deleteData: DeleteData }) {
  const { view, button, act } = deleteData;
  if (view === null) {
    return null;
  }

  return (
    <>
      <SettingsGroup
        title="Your data"
        content={view.content}
        groupRef={noteGroup}
        actionRef={button}
        onAction={act}
      />
      {view.appleSteps && (
        <SettingsGroup title={APPLE_STEPS_TITLE} content={APPLE_CONTENT}>
          <SettingsWebLink {...APPLE_HELP} />
        </SettingsGroup>
      )}
    </>
  );
}

const APPLE_CONTENT = { lead: null, notes: APPLE_STEPS, action: null, problem: null };

/** What the deletion asks, and in the store apps what became of it when it failed. */
export function DeleteDataQuestions({ deleteData }: { deleteData: DeleteData }) {
  const { view, button, question, failure } = deleteData;
  const { account, open, agree, cancel } = question;

  return (
    <>
      <Question
        open={open}
        title={account ? "Delete your account?" : "Delete your data?"}
        description={account ? DESCRIPTION : `${DESCRIPTION} This covers this device only.`}
        agree={account ? "Delete my account" : "Delete my data"}
        destructive
        returnFocusTo={() => button.current}
        onAgree={agree}
        onCancel={cancel}
      />
      {view !== null && view.alert !== null && (
        <Question
          {...view.alert}
          open={failure.open}
          returnFocusTo={() => null}
          onAgree={failure.agree}
          onCancel={failure.cancel}
        />
      )}
    </>
  );
}
