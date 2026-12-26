import { useUser } from "@clerk/expo";
import { useState } from "react";

import { useAccountSession } from "../../client/hooks/useAccountSession";
import { useStore } from "../../client/hooks/useStore";
import {
  SIGNED_OUT,
  TALLEST_ACCOUNT_VIEWS,
  accountSettingView,
  signOutProblem,
  type AccountSetting as Setting,
} from "../../client/logic/accountSetting";
import { SIGN_IN_FROM_SETTINGS } from "../../client/logic/signInPath";
import { dataDeletion } from "../../client/services/dataDeletion";
import { signInWaitRanOut } from "../../client/services/signInWait";
import { signOut } from "../../client/services/signOut";
import { browserTurnAlerts } from "../../client/services/turnAlerts";
import { SettingsGroup, SettingsRouteLink } from "../shell/SettingsPage";

/** Where someone signs in, or sees who is signed in and signs out. */
export function AccountSetting() {
  const { isLoaded, isSignedIn, end } = useAccountSession();
  const { user } = useUser();
  const waitRanOut = useStore(signInWaitRanOut);
  const deleting = useStore(dataDeletion).type === "deleting";
  const leaving = useStore(signOut);
  const isLeaving = leaving.type === "signingOut";
  const [signedOutHere, setSignedOutHere] = useState(false);
  const signedIn = isSignedIn === true;
  // That they signed out is old news once someone signs in.
  const [wasSignedIn, setWasSignedIn] = useState(signedIn);
  if (wasSignedIn !== signedIn) {
    setWasSignedIn(signedIn);
    if (signedIn) {
      setSignedOutHere(false);
    }
  }

  // The visit that asked for it may have gone, so whichever is open when it works says so.
  const [wasLeaving, setWasLeaving] = useState(isLeaving);
  if (wasLeaving !== isLeaving) {
    setWasLeaving(isLeaving);
    setSignedOutHere(leaving.type === "idle" && !signedIn);
  }

  const setting: Setting = signedIn
    ? {
        type: "signedIn",
        email: user?.primaryEmailAddress?.emailAddress ?? null,
        signOut: leaving,
        deleting,
      }
    : isLoaded || waitRanOut
      ? { type: "signedOut", justNow: signedOutHere || isLeaving }
      : { type: "loading" };

  const leave = async (): Promise<string | null> => {
    if (deleting || isLeaving) {
      return null;
    }

    await signOut.run({ end, alerts: browserTurnAlerts() });
    const problem = signOutProblem(signOut.getSnapshot());
    if (problem !== null) {
      return problem;
    }
    dataDeletion.finish();

    return SIGNED_OUT;
  };

  return (
    <SettingsGroup
      title="Account"
      content={accountSettingView(setting)}
      // Someone who came signed out has no use for the room.
      roomFor={setting.type === "signedOut" && !setting.justNow ? [] : TALLEST_ACCOUNT_VIEWS}
      onAction={leave}
      linkFirst
    >
      {setting.type === "signedOut" && (
        <SettingsRouteLink href={SIGN_IN_FROM_SETTINGS} label="Sign in" />
      )}
    </SettingsGroup>
  );
}
