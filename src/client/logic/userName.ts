import {
  MAX_DISPLAY_NAME_LENGTH,
  displayNameLength,
  validateDisplayName,
  type ValidationFailure,
} from "../../shared/validation";
import type { RenameRequest, RenameResponse, UseDisplayNameIn } from "../../shared/api";
import type { ApiFailure } from "../api/api";
import type { SettingsGroupContent } from "./settingsGroup";

export type UserNameLoad =
  | { type: "loading" }
  /** `displayName` is null until the user has chosen a name. */
  | { type: "loaded"; displayName: string | null }
  | { type: "failed"; failure: ApiFailure };

export interface NameProblem {
  message: string;
  /** Whether the name may be the user's own, on an account they have not signed in to here. */
  offersSignIn: boolean;
}

/** What a form does about the name field: wait, ask for a name, already have one, or couldn't find out. */
export type NameStep = "loading" | "ask" | "known" | "failed";

export function nameStep(load: UserNameLoad): NameStep {
  if (load.type !== "loaded") {
    return load.type;
  }

  return load.displayName === null ? "ask" : "known";
}

/** Where a new name can go, as a form that asks for one offers it. The first is chosen already. */
export type NameChoices<Reach extends string> = readonly [
  { value: Reach; label: string },
  ...{ value: Reach; label: string }[],
];

const THIS_STORY = { value: "this_story", label: "This story only" } as const;
const THIS_AND_FUTURE = {
  value: "this_and_future_stories",
  label: "This and future stories",
} as const;
const ALL = { value: "all_stories", label: "All my stories, past ones too" } as const;

export const USE_NAME_IN = "Use the new name in";

export const JOIN_CHOICES: NameChoices<UseDisplayNameIn> = [THIS_STORY, THIS_AND_FUTURE, ALL];

export const RENAME_CHOICES: NameChoices<RenameRequest["useDisplayNameIn"]> = [
  ALL,
  { value: "future_stories", label: "Future stories only" },
];

/** A new story is a clash with nobody, so a name is changed here only when it broke the rules. */
export const START_CHOICES: NameChoices<UseDisplayNameIn> = [THIS_STORY, THIS_AND_FUTURE];

/**
 * What a create, join or rename says when it is refused over the name `tried`, or null when the
 * name is not why. `isKnown` is for a name that was filled in, which only this story may want
 * changed.
 */
export function nameRefusal(
  failure: ApiFailure,
  { tried, isKnown, isSignedIn }: { tried: string; isKnown: boolean; isSignedIn: boolean },
): NameProblem | null {
  if (failure.type !== "rejected") {
    return null;
  }
  if (failure.code === "name_taken") {
    const taken = `This story already has a writer called ${tried}.`;
    if (isKnown) {
      return { message: `${taken} Pick another name to use here.`, offersSignIn: false };
    }

    return isSignedIn
      ? { message: `${taken} Pick another name.`, offersSignIn: false }
      : { message: `${taken} Pick another name, or sign in if that’s you.`, offersSignIn: true };
  }
  if (failure.code === "text_not_allowed" && failure.field === "displayName") {
    return { message: "That name breaks the rules. Pick another.", offersSignIn: false };
  }
  if (failure.code === "invalid_display_name") {
    return { message: "Check your name and try again.", offersSignIn: false };
  }

  return null;
}

/** What a change of name did, for the person who asked for it. */
export function renamedLine(
  displayName: string,
  { renamedStoryCount, storiesWithNameTaken }: RenameResponse,
): string {
  if (renamedStoryCount === 0) {
    const fromNow = `New stories will use ${displayName}.`;

    return storiesWithNameTaken.length === 0 ? fromNow : `No stories changed. ${fromNow}`;
  }

  return `You’re ${displayName} in ${renamedStoryCount === 1 ? "one story" : `${renamedStoryCount.toString()} stories`}.`;
}

/** What the settings say of the name filled in next time. */
export function nameSettingView(load: UserNameLoad): SettingsGroupContent {
  return { lead: nameSettingLead(load), notes: [], action: null, problem: null };
}

function nameSettingLead(load: UserNameLoad): SettingsGroupContent["lead"] {
  if (load.type === "loading") {
    return { text: "Loading…", is: "loading" };
  }
  if (load.type === "failed") {
    return { text: "Couldn’t load your name.", is: "failure" };
  }

  return { text: load.displayName ?? "You haven’t chosen a name yet.", is: "fact" };
}

/** Says how many stories kept the old name when `displayName` was to go in all of them, or null for none. */
export function keptNameNotice(displayName: string, storyCount: number): string | null {
  if (storyCount === 0) {
    return null;
  }

  return storyCount === 1
    ? `One story keeps your old name, because it already has a writer called ${displayName}.`
    : `${storyCount.toString()} stories keep your old name, because each already has a writer called ${displayName}.`;
}

/**
 * The line under a name field: what the name is for, or how far over the limit it is. The page that
 * changes a name is in Settings, so it has no need to name them.
 */
export function nameHint(typed: string, isInSettings: boolean): { text: string; isOver: boolean } {
  const over = displayNameLength(typed) - MAX_DISPLAY_NAME_LENGTH;
  if (over > 0) {
    const limit = MAX_DISPLAY_NAME_LENGTH.toString();

    return {
      text: `${over.toString()} over. Names can be at most ${limit} characters.`,
      isOver: true,
    };
  }

  return {
    text: isInSettings
      ? "Others see it next to your passages."
      : "Others see it next to your passages. You can change it in Settings.",
    isOver: false,
  };
}

export interface NameRequest {
  displayName: string;
  /** Said only when a name that was filled in has been changed. */
  useDisplayNameIn?: UseDisplayNameIn;
}

export type NameToSend =
  | { ok: true; request: NameRequest }
  | { ok: false; problem: ValidationFailure };

/**
 * What a create or join request carries for the name. `changed` is null for a name that was filled
 * in and stands; otherwise it is what the field holds and, for someone who has a name, where the
 * new one goes.
 */
export function nameToSend(
  known: string | null,
  changed: { typed: string; useDisplayNameIn: UseDisplayNameIn } | null,
): NameToSend {
  if (known !== null && changed === null) {
    return { ok: true, request: { displayName: known } };
  }

  const checked = validateDisplayName(changed?.typed ?? "");
  if (!checked.ok) {
    return { ok: false, problem: checked.reason };
  }

  return {
    ok: true,
    request: {
      displayName: checked.value,
      ...(known !== null && changed !== null && { useDisplayNameIn: changed.useDisplayNameIn }),
    },
  };
}

/** Whether a request that worked has changed the name that is filled in next time. */
export function setsDefaultName(known: string | null, { useDisplayNameIn }: NameRequest): boolean {
  return known === null || (useDisplayNameIn ?? "this_story") !== "this_story";
}
