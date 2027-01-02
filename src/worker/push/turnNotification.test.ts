import { describe, expect, it } from "vitest";

import { turnPushPayloadSchema } from "../../shared/api";
import { TURN_WINDOW_MS } from "../../shared/validation";
import type { Notice } from "./storyEventNotifications";
import {
  excerpt,
  MAX_EXCERPT_BYTES,
  MAX_EXCERPT_LENGTH,
  MIN_PUSH_TTL_SECONDS,
  storyNotification,
} from "./turnNotification";

const T0 = 1_700_000_000_000;

const input = {
  storyId: "abc12",
  notice: { kind: "turnPassed" } as const,
  quote: "It was a dark and stormy night.",
  origin: "https://app.andthen.page",
  now: T0,
  turnEndsAt: T0 + 24 * 60 * 60 * 1000,
};

const passage = {
  kind: "passage",
  authorId: "u-ben",
  authorName: "Ben",
  text: "Then the lamp went out.",
  holderName: "Cal",
  between: [],
  isPlaceCertain: true,
} as const;

const shown = (notice: Notice, quote: string | null = input.quote) => {
  const { title, body } = storyNotification({ ...input, notice, quote }).data.notification;

  return { title, body };
};

const ttl = (turnEndsAt: number | null) => storyNotification({ ...input, turnEndsAt }).ttlSeconds;

describe("storyNotification", () => {
  it("is a declarative push that opens the story and replaces the story's earlier one", () => {
    const message = storyNotification(input);

    expect(turnPushPayloadSchema.safeParse(message.data).success).toBe(true);
    expect(message).toEqual({
      storyId: "abc12",
      data: {
        web_push: 8030,
        notification: {
          title: "Your turn",
          body: "It was a dark and stormy night.",
          navigate: "https://app.andthen.page/abc12",
          tag: "turn-abc12",
        },
      },
      topic: "turn-abc12",
      ttlSeconds: 86_400,
    });
  });

  it.each<[string, Notice, string, string]>([
    ["a turn that passed", { kind: "turnPassed" }, "Your turn", "It was a dark and stormy night."],
    [
      "a passage, to the holder",
      { kind: "passageForHolder", authorId: "u-ben", text: "unread" },
      "Your turn",
      "It was a dark and stormy night.",
    ],
    ["a turn that time started", { kind: "canStart" }, "Your turn", "You can start now."],
    [
      "a new writer",
      { kind: "joined", name: "Dee" },
      "Dee joined",
      "It was a dark and stormy night.",
    ],
  ])("words %s", (_name, notice, title, body) => {
    expect(shown(notice)).toEqual({ title, body });
  });

  it.each([
    [[], true, "You’re next."],
    [[], false, "You’re next, unless someone joins first."],
    [["Ada"], true, "Then Ada’s, then yours."],
    [["Ada", "Eve"], true, "Then Ada’s, then Eve’s, then yours."],
    [["Ada", "Eve", "Fay"], true, "Yours is 4 turns away."],
  ])("tells a writer behind %j their place", (between, isPlaceCertain, place) => {
    expect(shown({ ...passage, between, isPlaceCertain })).toEqual({
      title: "Ben wrote",
      body: `“It was a dark and stormy night.” It’s Cal’s turn. ${place}`,
    });
  });

  it("gives speech inside a quoted passage single marks", () => {
    expect(shown(passage, "“Run,” she said.").body).toBe(
      "“‘Run,’ she said.” It’s Cal’s turn. You’re next.",
    );
  });

  it("quotes nothing when the words are withheld", () => {
    expect(shown({ kind: "turnPassed" }, null).body).toBe("");
    expect(shown({ kind: "joined", name: "Dee" }, null).body).toBe("");
    expect(shown(passage, null).body).toBe("It’s Cal’s turn. You’re next.");
  });

  it("takes the origin it is given, so a preview links to the preview", () => {
    const { data } = storyNotification({ ...input, origin: "https://andthen-preview.example.dev" });

    expect(data.notification.navigate).toBe("https://andthen-preview.example.dev/abc12");
  });

  it("lives for the seconds left in the turn, rounded up", () => {
    expect(ttl(T0 + 3_600_001)).toBe(3601);
    expect(ttl(T0 + 3_600_000)).toBe(3600);
  });

  it("lives at least a minute, however little of the turn is left", () => {
    expect(MIN_PUSH_TTL_SECONDS).toBe(60);
    expect(ttl(T0 + 59_000)).toBe(60);
    expect(ttl(T0 + 60_000)).toBe(60);
    expect(ttl(T0 + 61_000)).toBe(61);
    expect(ttl(T0)).toBe(60);
  });

  it("lives a whole turn window while nobody holds the turn", () => {
    expect(ttl(null)).toBe(TURN_WINDOW_MS / 1000);
  });

  // A push service refuses more than about 4 KB, and one character can hold any number of accents.
  it("stays small enough to send whatever the writers are called", () => {
    const heavy = `e${"\u0301".repeat(40)}`.repeat(40);

    const message = storyNotification({
      storyId: "ab12c",
      notice: {
        kind: "passage",
        authorId: "ben",
        authorName: heavy,
        text: heavy,
        holderName: heavy,
        between: [heavy, heavy],
        isPlaceCertain: true,
      },
      quote: heavy,
      origin: "https://app.example",
      now: 0,
      turnEndsAt: null,
    });

    expect(bytes(JSON.stringify(message.data))).toBeLessThan(3000);
  });
});

const bytes = (text: string) => Buffer.byteLength(text, "utf8");

describe("excerpt", () => {
  it("keeps a short opening as it is", () => {
    expect(excerpt("Once upon a time.")).toBe("Once upon a time.");
  });

  it("keeps an opening of exactly the limit", () => {
    const text = "a".repeat(MAX_EXCERPT_LENGTH);

    expect(excerpt(text)).toBe(text);
  });

  it("cuts a long opening at a word and ends it with an ellipsis", () => {
    const text = "The old lighthouse keeper had not spoken to another soul in nearly forty years.";

    const result = excerpt(text);

    expect(result).toBe("The old lighthouse keeper had not spoken to another soul in…");
    expect(result.length).toBeLessThanOrEqual(MAX_EXCERPT_LENGTH + 1);
  });

  it("keeps the last word when the cut falls exactly on a word boundary", () => {
    const text = `${"a".repeat(MAX_EXCERPT_LENGTH - 5)} word and more`;

    expect(excerpt(text)).toBe(`${"a".repeat(MAX_EXCERPT_LENGTH - 5)} word…`);
  });

  it("cuts a long single word where it stands", () => {
    expect(excerpt("a".repeat(100))).toBe(`${"a".repeat(MAX_EXCERPT_LENGTH)}…`);
  });

  it("turns newlines and runs of spaces into single spaces and trims the ends", () => {
    expect(excerpt("  One\n\ntwo \t three  ")).toBe("One two three");
  });

  it("counts an emoji as one character and never splits it", () => {
    const text = "😀".repeat(MAX_EXCERPT_LENGTH + 1);

    expect(excerpt(text)).toBe(`${"😀".repeat(MAX_EXCERPT_LENGTH)}…`);
  });

  // A push service refuses a large message, and one character can hold any number of accents.
  it("keeps to the limit in bytes, cutting between characters", () => {
    const character = `e${"\u0301".repeat(30)}`;

    const result = excerpt(character.repeat(40));

    expect(bytes(result)).toBeLessThanOrEqual(MAX_EXCERPT_BYTES);
    expect(result).toBe(
      `${character.repeat(Math.floor((MAX_EXCERPT_BYTES - bytes("…")) / bytes(character)))}…`,
    );
  });

  it("quotes only an ellipsis when the first character alone is over the limit in bytes", () => {
    expect(excerpt(`a${"\u0301".repeat(2100)}`)).toBe("…");
  });
});
