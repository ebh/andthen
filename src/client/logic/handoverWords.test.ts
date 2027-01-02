import { describe, expect, it } from "vitest";

import type { PreviewHandoverResponse } from "../../shared/api";
import { handoverProblem, handoverQuestion } from "./handoverWords";

const BEN: PreviewHandoverResponse = {
  displayName: "Ben",
  storyId: "abc12",
  opening: "Once.",
  openingAuthorId: "u1",
  storyCount: 2,
  needsMerge: false,
};
const MERGE = { ...BEN, needsMerge: true };

describe("handoverQuestion", () => {
  it("names the person, and warns about a link from someone else", () => {
    expect(handoverQuestion("page_started", BEN)).toEqual({
      title: "Open as Ben?",
      storyLead: "Your browser has this story open:",
      notes: [
        "Go on only if you just tapped “Open And then” in your browser. If someone sent you a link, don’t.",
        "This app then reads and writes as Ben.",
      ],
      agree: "Open as Ben",
      agreeing: "Opening…",
    });
  });

  it("makes sense for someone with no name and no story", () => {
    expect(
      handoverQuestion("page_started", { ...BEN, displayName: null, storyId: null }),
    ).toMatchObject({
      title: "Open as the person in your browser?",
      storyLead: null,
      notes: [expect.any(String), "This app then reads and writes as the person in your browser."],
      agree: "Open And then",
    });
  });

  it("says what putting stories together does, and that the browser loses them after a link", () => {
    const linked = handoverQuestion("page_started", MERGE);
    expect(linked.title).toBe("Put your stories together?");
    expect(linked.notes).toEqual([
      expect.stringMatching(/^Go on only if/),
      "You’re in 2 stories as Ben in your browser. They join the stories in this app. Your browser then stops showing what it had.",
      "You can’t undo this.",
    ]);

    expect(handoverQuestion("app_started", MERGE).notes).toEqual([
      "You’re in 2 stories as Ben in your browser. They join the stories in this app.",
      "You can’t undo this.",
    ]);
  });

  it.each([
    [1, "Ben", "You’re in 1 story as Ben in your browser. It joins the stories in this app."],
    [0, "Ben", "What you wrote as Ben in your browser joins the stories in this app."],
    [3, null, "You’re in 3 stories in your browser. They join the stories in this app."],
  ])("counts %j for %j", (storyCount, displayName, line) => {
    const { notes } = handoverQuestion("app_started", { ...MERGE, storyCount, displayName });

    expect(notes[0]).toBe(line);
  });
});

describe("handoverProblem", () => {
  const invalid = { type: "rejected", status: 410, code: "handover_invalid" } as const;

  it("says how to get another link", () => {
    expect(handoverProblem("page_started", invalid)).toEqual({
      title: "This link has stopped working",
      help: "It works once, for five minutes. Go back to your browser and tap “Open And then” again.",
      canTryAgain: false,
    });
    expect(handoverProblem("app_started", invalid).help).toMatch(/browser and try again\.$/);
  });

  it("offers another try, except to someone suspended", () => {
    expect(handoverProblem("page_started", { type: "unreadable", status: 502 })).toEqual({
      title: "Couldn’t open your stories",
      help: "Couldn’t open your stories. Try again.",
      canTryAgain: true,
    });
    const suspended = handoverProblem("page_started", {
      type: "rejected",
      status: 403,
      code: "user_suspended",
    });
    expect(suspended.help).toMatch(/^You’re suspended/);
    expect(suspended.canTryAgain).toBe(false);
  });
});
