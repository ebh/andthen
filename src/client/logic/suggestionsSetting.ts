import type { SettingsGroupContent } from "./settingsGroup";

/** What the settings page knows of the user's suggestion consent. */
export type SuggestionsSetting =
  | { type: "loading" }
  | { type: "loadFailed"; retrying: boolean }
  | { type: "agreed"; stopping: boolean; stopFailed: boolean }
  /** Withdrawn while the page has been open. */
  | { type: "stopped" }
  | { type: "notAgreed" };

export const AGREED: SuggestionsSetting = { type: "agreed", stopping: false, stopFailed: false };

export interface SuggestionsSettingView extends SettingsGroupContent {
  action: (NonNullable<SettingsGroupContent["action"]> & { press: "stop" | "retry" }) | null;
}

const LOADING = "Loading…";
const TRY_AGAIN = "Try again";
const LOAD_FAILED = "Couldn’t load your AI suggestions setting.";
const STOP = "Stop using AI suggestions";
const STOPPING = "Stopping…";
const STOP_FAILED = "Couldn’t stop AI suggestions. Try again.";
const WITH_OTHERS =
  "When other writers ask for suggestions, the text sent can still include your passages.";
const STOPPED = "You’ve stopped using AI suggestions.";
const STOPPED_MEANS = "Nothing more is sent for you unless you agree again.";

export function hasAnswer({ type }: SuggestionsSetting): boolean {
  return type === "agreed" || type === "stopped" || type === "notAgreed";
}

/** `consent` is undefined from an older Worker, which does not say. */
export function afterAnswer(
  shown: SuggestionsSetting,
  consent: boolean | undefined,
): SuggestionsSetting {
  if (consent === undefined) {
    return afterAskFailed(shown);
  }
  if (consent) {
    return shown.type === "agreed" ? shown : AGREED;
  }

  // A withdrawal whose answer was lost had worked after all.
  return shown.type === "stopped" || (shown.type === "agreed" && shown.stopFailed)
    ? { type: "stopped" }
    : { type: "notAgreed" };
}

/** An answer that can't be asked for again is still the answer. */
export function afterAskFailed(shown: SuggestionsSetting): SuggestionsSetting {
  return hasAnswer(shown) ? shown : { type: "loadFailed", retrying: false };
}

/** What the next visit opens with: what happened on this one is over. */
export function afterLeaving(shown: SuggestionsSetting): SuggestionsSetting {
  switch (shown.type) {
    case "stopped": {
      return { type: "notAgreed" };
    }
    case "loadFailed": {
      return { type: "loading" };
    }
    case "agreed": {
      return { ...shown, stopFailed: false };
    }
    default: {
      return shown;
    }
  }
}

export function suggestionsSettingView(setting: SuggestionsSetting): SuggestionsSettingView {
  switch (setting.type) {
    case "loading": {
      return { ...NOTHING, lead: { text: LOADING, is: "loading" } };
    }
    case "loadFailed": {
      return {
        ...NOTHING,
        lead: { text: LOAD_FAILED, is: "failure" },
        action: {
          press: "retry",
          label: setting.retrying ? LOADING : TRY_AGAIN,
          labels: [TRY_AGAIN, LOADING],
          busy: setting.retrying,
        },
      };
    }
    case "agreed": {
      return {
        lead: null,
        notes: [
          "You agreed to send story text to AI when you ask for suggestions. If you stop, you can agree again later.",
          WITH_OTHERS,
        ],
        action: {
          press: "stop",
          label: setting.stopping ? STOPPING : STOP,
          labels: [STOP, STOPPING],
          busy: setting.stopping,
        },
        problem: setting.stopFailed ? STOP_FAILED : null,
      };
    }
    case "stopped": {
      return {
        ...NOTHING,
        lead: { text: STOPPED, is: "answer" },
        notes: [STOPPED_MEANS, WITH_OTHERS],
      };
    }
    default: {
      return {
        ...NOTHING,
        lead: { text: "On your turn, you can ask AI for suggestions.", is: "answer" },
        notes: ["You’ll be asked to agree first.", WITH_OTHERS],
      };
    }
  }
}

const NOTHING: SuggestionsSettingView = { lead: null, notes: [], action: null, problem: null };

/** One of these is the tallest view on any screen, so a page that keeps room for them holds still. */
export const TALLEST_VIEWS: readonly SuggestionsSettingView[] = [
  suggestionsSettingView({ type: "agreed", stopping: false, stopFailed: true }),
  suggestionsSettingView({ type: "stopped" }),
  suggestionsSettingView({ type: "notAgreed" }),
  suggestionsSettingView({ type: "loadFailed", retrying: false }),
];

/** What a screen reader hears when a press of the action has come to this. */
export function outcomeText(setting: SuggestionsSetting): string {
  const { lead, notes, problem } = suggestionsSettingView(setting);

  return (
    problem ?? [lead?.text, ...notes.slice(0, 1)].filter((said) => said !== undefined).join(" ")
  );
}
