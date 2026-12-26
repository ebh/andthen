import { describe, expect, it } from "vitest";

import {
  TALLEST_VIEWS,
  afterAnswer,
  afterAskFailed,
  afterLeaving,
  outcomeText,
  suggestionsSettingView,
  type SuggestionsSetting,
} from "./suggestionsSetting";

const LOADING: SuggestionsSetting = { type: "loading" };
const LOAD_FAILED: SuggestionsSetting = { type: "loadFailed", retrying: false };
const AGREED: SuggestionsSetting = { type: "agreed", stopping: false, stopFailed: false };
const STOPPING: SuggestionsSetting = { type: "agreed", stopping: true, stopFailed: false };
const STOP_FAILED: SuggestionsSetting = { type: "agreed", stopping: false, stopFailed: true };
const STOPPED: SuggestionsSetting = { type: "stopped" };
const NOT_AGREED: SuggestionsSetting = { type: "notAgreed" };

const WITH_OTHERS =
  "When other writers ask for suggestions, the text sent can still include your passages.";

describe("afterAnswer", () => {
  it.each<[string, SuggestionsSetting, boolean | undefined, SuggestionsSetting]>([
    ["a yes while loading", LOADING, true, AGREED],
    ["a no while loading", LOADING, false, NOT_AGREED],
    ["a yes after a failure to load", LOAD_FAILED, true, AGREED],
    ["a yes that is already on show", STOP_FAILED, true, STOP_FAILED],
    ["a yes given elsewhere after stopping here", STOPPED, true, AGREED],
    ["a no that is already on show as stopped", STOPPED, false, STOPPED],
    ["a no to a yes, withdrawn elsewhere", AGREED, false, NOT_AGREED],
    ["a no after a stop that seemed to fail", STOP_FAILED, false, STOPPED],
    ["no word from an older Worker while loading", LOADING, undefined, LOAD_FAILED],
    ["no word from an older Worker with an answer on show", AGREED, undefined, AGREED],
  ])("%s", (_case, shown, consent, next) => {
    expect(afterAnswer(shown, consent)).toEqual(next);
  });
});

describe("afterAskFailed", () => {
  it.each<[string, SuggestionsSetting, SuggestionsSetting]>([
    ["fails a first load", LOADING, LOAD_FAILED],
    ["ends a retry", { type: "loadFailed", retrying: true }, LOAD_FAILED],
    ["keeps a yes", AGREED, AGREED],
    ["keeps a stop", STOPPED, STOPPED],
    ["keeps a no", NOT_AGREED, NOT_AGREED],
  ])("%s", (_case, shown, next) => {
    expect(afterAskFailed(shown)).toEqual(next);
  });
});

describe("afterLeaving", () => {
  it.each<[string, SuggestionsSetting, SuggestionsSetting]>([
    ["a stop is just a no", STOPPED, NOT_AGREED],
    ["a failure to load is loaded afresh", LOAD_FAILED, LOADING],
    ["a failure to stop is forgotten", STOP_FAILED, AGREED],
    ["a stop still on its way goes on", STOPPING, STOPPING],
    ["a no stays", NOT_AGREED, NOT_AGREED],
  ])("%s", (_case, shown, next) => {
    expect(afterLeaving(shown)).toEqual(next);
  });
});

describe("suggestionsSettingView", () => {
  it.each<[string, SuggestionsSetting, object]>([
    ["loading", LOADING, { lead: { text: "Loading…", is: "loading" }, notes: [], action: null }],
    [
      "failed to load",
      LOAD_FAILED,
      {
        lead: { text: "Couldn’t load your AI suggestions setting.", is: "failure" },
        notes: [],
        action: {
          press: "retry",
          label: "Try again",
          labels: ["Try again", "Loading…"],
          busy: false,
        },
      },
    ],
    [
      "loading again",
      { type: "loadFailed", retrying: true },
      {
        action: {
          press: "retry",
          label: "Loading…",
          labels: ["Try again", "Loading…"],
          busy: true,
        },
      },
    ],
    [
      "agreed",
      AGREED,
      {
        lead: null,
        notes: [
          "You agreed to send story text to AI when you ask for suggestions. If you stop, you can agree again later.",
          WITH_OTHERS,
        ],
        action: {
          press: "stop",
          label: "Stop using AI suggestions",
          labels: ["Stop using AI suggestions", "Stopping…"],
          busy: false,
        },
        problem: null,
      },
    ],
    [
      "stopping",
      STOPPING,
      {
        action: {
          press: "stop",
          label: "Stopping…",
          labels: ["Stop using AI suggestions", "Stopping…"],
          busy: true,
        },
      },
    ],
    ["failed to stop", STOP_FAILED, { problem: "Couldn’t stop AI suggestions. Try again." }],
    [
      "stopped",
      STOPPED,
      {
        lead: { text: "You’ve stopped using AI suggestions.", is: "answer" },
        notes: ["Nothing more is sent for you unless you agree again.", WITH_OTHERS],
        action: null,
      },
    ],
    [
      "not agreed",
      NOT_AGREED,
      {
        lead: { text: "On your turn, you can ask AI for suggestions.", is: "answer" },
        notes: ["You’ll be asked to agree first.", WITH_OTHERS],
        action: null,
      },
    ],
  ])("%s", (_case, setting, view) => {
    expect(suggestionsSettingView(setting)).toMatchObject(view);
  });
});

describe("TALLEST_VIEWS", () => {
  // Each is the tallest on some screen: a failure to load is on an iPad, where the notes are short.
  it.each<[string, SuggestionsSetting]>([
    ["a failure to stop", STOP_FAILED],
    ["a stop", STOPPED],
    ["no consent", NOT_AGREED],
    ["a failure to load", LOAD_FAILED],
  ])("has %s", (_case, setting) => {
    expect(TALLEST_VIEWS).toContainEqual(suggestionsSettingView(setting));
  });
});

describe("outcomeText", () => {
  it.each<[string, SuggestionsSetting, string]>([
    [
      "a stop",
      STOPPED,
      "You’ve stopped using AI suggestions. Nothing more is sent for you unless you agree again.",
    ],
    ["a failure to stop", STOP_FAILED, "Couldn’t stop AI suggestions. Try again."],
    ["a second failure to load", LOAD_FAILED, "Couldn’t load your AI suggestions setting."],
  ])("%s", (_case, setting, text) => {
    expect(outcomeText(setting)).toBe(text);
  });
});
