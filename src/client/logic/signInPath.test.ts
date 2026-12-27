import { describe, expect, it } from "vitest";

import {
  SIGN_IN_FROM_NEW_STORY,
  SIGN_IN_FROM_SETTINGS,
  SIGN_IN_FROM_STORY,
  afterSignIn,
} from "./signInPath";

describe("afterSignIn", () => {
  it.each<[string, unknown, string | null, string]>([
    ["the story that asked for it", "story", "abc12", "/abc12"],
    ["home when this tab has no story", "story", null, "/"],
    ["home when what this tab holds is no story ID", "story", "//evil.example", "/"],
    ["home when the reader came from there", undefined, "abc12", "/"],
    ["the new story being written", "new-story", "abc12", "/new-story"],
    ["Settings", "settings", "abc12", "/settings"],
    ["home for an address that names no known page", "elsewhere", "abc12", "/"],
  ])("opens %s", (_name, from, storyId, path) => {
    expect(afterSignIn(from, storyId).path).toBe(path);
  });

  // Pins that Clerk is never given the story ID: whoever holds it can join the story and read it.
  it("brings a reader back from Clerk without telling it the story", () => {
    expect(afterSignIn("story", "abc12").clerkReturnPath).toBe(SIGN_IN_FROM_STORY);
    expect(afterSignIn("new-story", "abc12").clerkReturnPath).toBe(SIGN_IN_FROM_NEW_STORY);
    expect(afterSignIn("settings", "abc12").clerkReturnPath).toBe(SIGN_IN_FROM_SETTINGS);
    expect(afterSignIn(undefined, "abc12").clerkReturnPath).toBe("/sign-in");
  });
});
