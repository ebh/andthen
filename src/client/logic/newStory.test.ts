import { describe, expect, it } from "vitest";

import {
  newStoryButton,
  newStoryNote,
  newStoryPress,
  startProblem,
  type NewStoryForm,
  type NewStoryPress,
} from "./newStory";

const written: NewStoryForm = {
  length: 18,
  nameStep: "ask",
  nameReady: false,
  nameAsked: false,
};
const signedIn = { ...written, nameStep: "known", nameReady: true } as const;
const named = { ...written, nameAsked: true, nameReady: true };

describe("newStoryPress", () => {
  it.each<[string, NewStoryForm, NewStoryPress]>([
    ["goes to the opening while there is none", { ...written, length: 0 }, "write"],
    ["goes to the opening when only the name is there", { ...named, length: 0 }, "write"],
    ["says an opening is too long", { ...signedIn, length: 281 }, "too-long"],
    ["asks who wrote the opening", written, "ask-name"],
    ["sends once there is a name field to check", { ...written, nameAsked: true }, "send"],
    ["sends at once for someone with a name", { ...signedIn, length: 280 }, "send"],
    ["shows that it is still checking the name", { ...written, nameStep: "loading" }, "ask-name"],
    ["waits for the name it has asked for", { ...named, nameStep: "loading" }, "wait"],
    ["checks the name again after a failure", { ...written, nameStep: "failed" }, "retry-name"],
  ])("%s", (_title, form, press) => {
    expect(newStoryPress(form)).toBe(press);
  });
});

describe("newStoryButton", () => {
  it.each<[string, NewStoryForm, string, boolean]>([
    ["is not ready with nothing written", { ...written, length: 0 }, "Start the story", false],
    [
      "is not ready for an opening that is too long",
      { ...signedIn, length: 281 },
      "Start the story",
      false,
    ],
    ["asks for a name once there is an opening", written, "Add your name", true],
    [
      "asks for one that could not be checked",
      { ...written, nameStep: "failed" },
      "Add your name",
      true,
    ],
    [
      "is not ready while it is checking",
      { ...written, nameStep: "loading" },
      "Start the story",
      false,
    ],
    [
      "is not ready until the name is filled in",
      { ...named, nameReady: false },
      "Start the story",
      false,
    ],
    ["starts the story with a name", named, "Start the story", true],
    ["starts the story at the limit", { ...signedIn, length: 280 }, "Start the story", true],
    ["starts with one letter", { ...signedIn, length: 1 }, "Start the story", true],
  ])("%s", (_title, form, label, ready) => {
    expect(newStoryButton(form)).toEqual({ label, ready });
  });
});

describe("newStoryNote", () => {
  it.each<[string, NewStoryForm, string]>([
    ["says nothing before anything is asked", { ...written, length: 0 }, ""],
    ["says what is missing beside a name", { ...named, length: 0 }, "Write the opening first"],
    [
      "says nothing is missing to someone with a name",
      { ...signedIn, length: 0, nameAsked: true },
      "",
    ],
    ["counts down near the limit", { ...named, length: 260 }, "20 left"],
    ["says how far over it is", { ...written, length: 283 }, "3 characters over"],
  ])("%s", (_title, form, note) => {
    expect(newStoryNote(form, true)).toBe(note);
  });
});

describe("startProblem", () => {
  const offline = "Can’t reach the server. Check your connection and try again.";

  it.each<[string, Parameters<typeof startProblem>, string | null]>([
    ["has nothing to say of a story not sent yet", [null, null], null],
    ["says why a story did not start", [{ type: "network" }, null], offline],
    [
      "does not claim that a story with no answer failed",
      [null, "unanswered"],
      "No answer from the server yet. Check your stories before you try again.",
    ],
    [
      "says why the next try failed, and still that the first may have worked",
      [{ type: "network" }, "unanswered"],
      `${offline} An earlier try may have started the story, so check your stories first.`,
    ],
    ["has nothing to say of one that started late", [null, "started"], null],
  ])("%s", (_title, [failure, earlier], problem) => {
    expect(startProblem(failure, earlier)).toBe(problem);
  });
});
