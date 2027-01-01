import {
  MAX_DISPLAY_NAME_LENGTH,
  displayNameKey,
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
  NameChoice<Reach>,
  ...NameChoice<Reach>[],
];

interface NameChoice<Reach extends string> {
  value: Reach;
  label: string;
  /** What the label leaves out, said under it. */
  note?: string;
}

const THIS_STORY = { value: "this_story", label: "This story only" } as const;
const THIS_AND_FUTURE = {
  value: "this_and_future_stories",
  label: "This and future stories",
} as const;
const ALL = { value: "all_stories", label: "All my stories, past ones too" } as const;

export const USE_NAME_IN = "Use the new name in";

export const JOIN_CHOICES: NameChoices<UseDisplayNameIn> = [THIS_STORY, THIS_AND_FUTURE, ALL];

export const RENAME_CHOICES: NameChoices<RenameRequest["useDisplayNameIn"]> = [
  { ...ALL, note: "This includes stories where you chose another name." },
  { value: "future_stories", label: "Future stories only" },
];

/** A new story is a clash with nobody, so a name is changed here only when it broke the rules. */
export const START_CHOICES: NameChoices<UseDisplayNameIn> = [THIS_STORY, THIS_AND_FUTURE];

/**
 * What a create, join or rename says when it is refused over the name `tried`, or null when the
 * name is not why. `isKnown` is for a name that was filled in, which only this story may want
 * changed. A taken name is said as its writer spells it, where `writerNames` holds it.
 */
export function nameRefusal(
  failure: ApiFailure,
  {
    tried,
    isKnown,
    isSignedIn,
    writerNames = [],
  }: { tried: string; isKnown: boolean; isSignedIn: boolean; writerNames?: readonly string[] },
): NameProblem | null {
  if (failure.type !== "rejected") {
    return null;
  }
  if (failure.code === "name_taken") {
    const key = displayNameKey(tried);
    const theirs = writerNames.find((name) => displayNameKey(name) === key) ?? tried;
    const taken = `This story already has a writer called ${theirs}.`;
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

/** Whether pressing to change `name` asks for anything: it is another name, or a choice was made. */
export function isRenameReady(name: string, typed: string, hasChosen: boolean): boolean {
  const checked = validateDisplayName(typed);

  return checked.ok && (hasChosen || checked.value !== name);
}

/** What a change of name did, for the person who asked for it. */
export function renamedLine(
  displayName: string,
  useDisplayNameIn: RenameRequest["useDisplayNameIn"],
  { renamedStoryCount, storiesWithNameTaken }: RenameResponse,
): string {
  if (useDisplayNameIn === "future_stories") {
    return `New stories will use ${displayName}. The stories you’re in now keep the name they have.`;
  }
  if (renamedStoryCount === 0 && storiesWithNameTaken.length > 0) {
    return `No stories changed. New stories will use ${displayName}.`;
  }

  return `You’re now ${displayName}. Your new stories will use it too.`;
}

/** What the settings say of the name filled in next time. */
export function nameSettingView(load: UserNameLoad): SettingsGroupContent {
  const named = load.type === "loaded" && load.displayName !== null;

  return {
    lead: nameSettingLead(load),
    notes: named ? ["New stories use this name. A story can have its own."] : [],
    action: null,
    problem: null,
  };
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
    ? `One story still has your old name, because it already has a writer called ${displayName}.`
    : `${storyCount.toString()} stories still have your old name, because each already has a writer called ${displayName}.`;
}

/** The same after a join, where it must not read as the story just joined. */
export function joinKeptNameNotice(displayName: string, storyCount: number): string | null {
  if (storyCount === 0) {
    return null;
  }

  return storyCount === 1
    ? `You still have your old name in one other story, because it already has a writer called ${displayName}.`
    : `You still have your old name in ${storyCount.toString()} other stories, because each already has a writer called ${displayName}.`;
}

/**
 * The line under a name field: what the name is for, or how far over the limit it is.
 * `offersSettings` is false on the page that is in Settings, and for a name that this story alone may
 * take.
 */
export function nameHint(
  typed: string,
  offersSettings: boolean,
): { text: string; isOver: boolean } {
  const over = displayNameLength(typed) - MAX_DISPLAY_NAME_LENGTH;
  if (over > 0) {
    const limit = MAX_DISPLAY_NAME_LENGTH.toString();

    return {
      text: `${over.toString()} over. Names can be at most ${limit} characters.`,
      isOver: true,
    };
  }

  return {
    text: offersSettings
      ? "Others see it next to your passages. You can change it in Settings."
      : "Others see it next to your passages.",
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
