import { describe, expect, it } from "vitest";

import {
  storeAppPushTokenIdSchema,
  storeAppPushTokenRequestSchema,
  storeAppPushTokenSchema,
  blockUserRequestSchema,
  createPassageRequestSchema,
  createStoryRequestSchema,
  createStoryResponseSchema,
  emptyRequestSchema,
  errorBodySchema,
  errorCodeSchema,
  plainErrorCodeSchema,
  vapidPublicKeyResponseSchema,
  pushSubscriptionSchema,
  pushSubscriptionIdSchema,
  joinRequestSchema,
  rejoinRequestSchema,
  liveMessageSchema,
  myStoriesQuerySchema,
  myStoriesResponseSchema,
  skipRequestSchema,
  storyIdSchema,
  meResponseSchema,
  storyViewSchema,
  suggestionsResponseSchema,
} from "./api";
import type { TurnRejection } from "./turnOrder";
import { MY_STORIES_DEFAULT_LIMIT, MY_STORIES_MAX_LIMIT } from "./validation";

const turnRejections = {
  stale_turn: true,
  not_your_turn: true,
  cannot_skip_self: true,
  no_one_to_skip_to: true,
} satisfies Record<TurnRejection, true>;

const storyView = {
  passages: [
    {
      id: "c1",
      authorId: "u1",
      authorName: "Ana",
      text: "Once.",
      startsParagraph: true,
      createdAt: 1,
    },
  ],
  participants: [
    { id: "p1", userId: "u1", displayName: "Ana" },
    { id: "p2", userId: "u2", displayName: "Ben" },
  ],
  turn: { holderId: "p2", endsAt: 86_400_001, version: 1 },
  me: "p1",
  lastReadPassageId: null,
};

describe("request schemas", () => {
  it("accept well-formed bodies", () => {
    expect(
      createStoryRequestSchema.safeParse({
        copyrightTermsVersion: 1,
        displayName: "Ana",
        opening: "Once.",
      }).success,
    ).toBe(true);
    expect(
      joinRequestSchema.safeParse({ copyrightTermsVersion: 1, displayName: "Ben" }).success,
    ).toBe(true);
    // A user who already has a name sends none.
    expect(
      createStoryRequestSchema.safeParse({ copyrightTermsVersion: 1, opening: "Once." }).success,
    ).toBe(true);
    expect(joinRequestSchema.safeParse({ copyrightTermsVersion: 1 }).success).toBe(true);
    expect(
      createPassageRequestSchema.safeParse({
        text: "Then.",
        turnVersion: 0,
        startsParagraph: false,
      }).success,
    ).toBe(true);
    expect(skipRequestSchema.safeParse({ turnVersion: 3 }).success).toBe(true);
    expect(rejoinRequestSchema.safeParse({}).success).toBe(true);
    expect(rejoinRequestSchema.safeParse({ copyrightTermsVersion: 1 }).success).toBe(true);
  });

  it.each([
    ["create without an opening", createStoryRequestSchema, { displayName: "Ana" }],
    ["join with a number name", joinRequestSchema, { displayName: 1 }],
    [
      "create passage without a version",
      createPassageRequestSchema,
      { text: "Then.", startsParagraph: false },
    ],
    [
      "create passage without text",
      createPassageRequestSchema,
      { turnVersion: 1, startsParagraph: false },
    ],
    [
      "create passage without startsParagraph",
      createPassageRequestSchema,
      { text: "Then.", turnVersion: 1 },
    ],
    [
      "create passage with a string startsParagraph",
      createPassageRequestSchema,
      { text: "Then.", turnVersion: 1, startsParagraph: "yes" },
    ],
    ["create without a copyright terms version", createStoryRequestSchema, { opening: "Once." }],
    ["join without a copyright terms version", joinRequestSchema, {}],
    [
      "join with a string copyright terms version",
      joinRequestSchema,
      { copyrightTermsVersion: "1" },
    ],
    ["rejoin with a field it doesn't know", rejoinRequestSchema, { displayName: "Ana" }],
    ["skip with a string version", skipRequestSchema, { turnVersion: "1" }],
    ["skip with a negative version", skipRequestSchema, { turnVersion: -1 }],
    ["skip with a fractional version", skipRequestSchema, { turnVersion: 1.5 }],
  ])("reject %s", (_case, schema, body) => {
    expect(schema.safeParse(body).success).toBe(false);
  });
});

describe("storyIdSchema", () => {
  it("accepts a lowercase five-character ID", () => {
    expect(storyIdSchema.parse("abc12")).toBe("abc12");
  });

  it.each(["", "abc1", "abc123", "ABC12", "abC12", "abc-1", " abc12", 12345])(
    "rejects %j",
    (id) => {
      expect(storyIdSchema.safeParse(id).success).toBe(false);
    },
  );
});

describe("createStoryResponseSchema", () => {
  it("accepts a story ID and rejects a missing or malformed one", () => {
    expect(createStoryResponseSchema.safeParse({ storyId: "abc12" }).success).toBe(true);
    expect(createStoryResponseSchema.safeParse({}).success).toBe(false);
    expect(createStoryResponseSchema.safeParse({ storyId: "garbage!" }).success).toBe(false);
  });
});

describe("storyViewSchema", () => {
  it("accepts a story with a turn holder", () => {
    expect(storyViewSchema.parse(storyView)).toEqual(storyView);
  });

  it("reads a story without a last read passage as one whose place is unknown", () => {
    const { lastReadPassageId: _omitted, ...older } = storyView;

    expect(storyViewSchema.parse(older).lastReadPassageId).toBeNull();
    expect(storyViewSchema.parse({ ...older, lastReadPassageId: "c1" }).lastReadPassageId).toBe(
      "c1",
    );
  });

  it("accepts a waiting story", () => {
    const waiting = { ...storyView, turn: { holderId: null, endsAt: null, version: 0 } };
    expect(storyViewSchema.safeParse(waiting).success).toBe(true);
  });

  it.each([
    ["a holder without an end time", { holderId: "p2", endsAt: null, version: 1 }],
    ["an end time without a holder", { holderId: null, endsAt: 5, version: 1 }],
    ["an empty holder ID", { holderId: "", endsAt: 5, version: 1 }],
    ["a negative end time", { holderId: "p2", endsAt: -1, version: 1 }],
    ["a missing version", { holderId: "p2", endsAt: 5 }],
  ])("rejects a turn with %s", (_case, turn) => {
    expect(storyViewSchema.safeParse({ ...storyView, turn }).success).toBe(false);
  });

  it.each([
    ["no me", { ...storyView, me: undefined }],
    [
      "a participant without a user ID",
      {
        ...storyView,
        participants: [{ id: "p1", displayName: "Ana" }],
      },
    ],
    ["an empty me", { ...storyView, me: "" }],
    [
      "a passage without an author name",
      {
        ...storyView,
        passages: [{ id: "c1", authorId: "u1", text: "x", startsParagraph: true, createdAt: 1 }],
      },
    ],
    [
      "a passage with an empty author ID",
      {
        ...storyView,
        passages: [
          {
            id: "c1",
            authorId: "",
            authorName: "Ana",
            text: "x",
            startsParagraph: true,
            createdAt: 1,
          },
        ],
      },
    ],
    [
      "a passage without startsParagraph",
      {
        ...storyView,
        passages: [{ id: "c1", authorId: "u1", authorName: "Ana", text: "x", createdAt: 1 }],
      },
    ],
    [
      "a passage with a fractional time",
      {
        ...storyView,
        passages: [
          {
            id: "c1",
            authorId: "u1",
            authorName: "Ana",
            text: "x",
            startsParagraph: true,
            createdAt: 1.5,
          },
        ],
      },
    ],
    ["a participant without a name", { ...storyView, participants: [{ id: "p1" }] }],
  ])("rejects a story with %s", (_case, view) => {
    expect(storyViewSchema.safeParse(view).success).toBe(false);
  });
});

describe("meResponseSchema", () => {
  it.each([{ displayName: "Ana" }, { displayName: null }])("accepts %j", (body) => {
    expect(meResponseSchema.safeParse(body).success).toBe(true);
  });

  it.each([{}, { displayName: 1 }])("rejects %j", (body) => {
    expect(meResponseSchema.safeParse(body).success).toBe(false);
  });
});

describe("suggestionsResponseSchema", () => {
  it.each([[["a"]], [["a", "b"]], [["a", "b", "c"]]])("accepts %j", (suggestions) => {
    expect(suggestionsResponseSchema.safeParse({ suggestions }).success).toBe(true);
  });

  it.each([[[]], [["a", "b", "c", "d"]], [["a", "b", 3]]])("rejects %j", (suggestions) => {
    expect(suggestionsResponseSchema.safeParse({ suggestions }).success).toBe(false);
  });
});

describe("liveMessageSchema", () => {
  it("accepts a version and rejects anything else", () => {
    expect(liveMessageSchema.parse({ version: 4 })).toEqual({ version: 4 });
    expect(liveMessageSchema.safeParse({ version: "4" }).success).toBe(false);
    expect(liveMessageSchema.safeParse("ping").success).toBe(false);
  });
});

describe("myStoriesResponseSchema", () => {
  const waiting = {
    id: "abc12",
    opening: "Once.",
    openingAuthorId: "u1",
    holderName: null,
    isMyTurn: false,
    endsAt: null,
    writerCount: 1,
  };

  it("accepts a waiting story and a running one", () => {
    const running = { ...waiting, holderName: "Ben", isMyTurn: true, endsAt: 5 };

    expect(
      myStoriesResponseSchema.parse({ stories: [waiting, running], nextCursor: null }).stories,
    ).toHaveLength(2);
  });

  it("accepts a story from an older Worker that names no participant and no opening author", () => {
    const { openingAuthorId: _omitted, ...older } = waiting;

    expect(
      myStoriesResponseSchema.parse({ stories: [older], nextCursor: null }).stories[0],
    ).toEqual(older);
  });

  it("refuses a story with no writers or a malformed ID", () => {
    expect(
      myStoriesResponseSchema.safeParse({
        stories: [{ ...waiting, writerCount: 0 }],
        nextCursor: null,
      }).success,
    ).toBe(false);
    expect(
      myStoriesResponseSchema.safeParse({
        stories: [{ ...waiting, id: "ABC12" }],
        nextCursor: null,
      }).success,
    ).toBe(false);
  });
});

describe("emptyRequestSchema", () => {
  it("accepts an empty object and refuses anything in it", () => {
    expect(emptyRequestSchema.safeParse({}).success).toBe(true);
    expect(emptyRequestSchema.safeParse({ turnVersion: 1 }).success).toBe(false);
  });
});

describe("errorBodySchema", () => {
  it.each(plainErrorCodeSchema.options)("accepts %s", (code) => {
    expect(errorBodySchema.parse({ error: code })).toEqual({ error: code });
  });

  // Pins that every way turnOrder can refuse an action has an API code. `satisfies` fails to
  // compile when a reason is added to TurnRejection and not listed here.
  it.each(Object.keys(turnRejections))("accepts the turn rejection %s", (reason) => {
    expect(errorBodySchema.parse({ error: reason })).toEqual({ error: reason });
  });

  // Pins each code routes and the client rely on by name; the loop over options above only
  // proves the schema accepts its own list.
  it.each([
    "bad_request",
    "forbidden_origin",
    "not_participant",
    "already_joined",
    "not_found",
    "payload_too_large",
    "internal_error",
    "name_taken",
    "story_full",
    "invalid_passage",
    "invalid_display_name",
    "ai_unavailable",
    "ai_rate_limited",
  ])("accepts the route code %s", (code) => {
    expect(errorBodySchema.parse({ error: code })).toEqual({ error: code });
  });

  it("carries the participant, the name, the opening and its author with left_story", () => {
    const body = {
      error: "left_story",
      participantId: "aaaaa",
      displayName: "Ana",
      opening: "Once.",
      openingAuthorId: "u1",
    };

    expect(errorBodySchema.parse(body)).toEqual(body);
    expect(errorCodeSchema.options).toContain("left_story");
  });

  it("carries the opening, its author and the writers with not_participant", () => {
    const body = {
      error: "not_participant",
      opening: "Once.",
      openingAuthorId: "u1",
      writerNames: ["Ana", "Ben"],
    };

    expect(errorBodySchema.parse(body)).toEqual(body);
  });

  it("accepts left_story from an older Worker that names no participant and no opening author", () => {
    const body = { error: "left_story", displayName: "Ana", opening: "Once." };

    expect(errorBodySchema.parse(body)).toEqual(body);
  });

  it("carries client_outdated as a plain code", () => {
    expect(errorBodySchema.parse({ error: "client_outdated" })).toEqual({
      error: "client_outdated",
    });
    expect(errorCodeSchema.options).toContain("client_outdated");
    expect(plainErrorCodeSchema.options).toContain("client_outdated");
  });

  it("carries invalid_session_token as a plain code", () => {
    expect(errorBodySchema.parse({ error: "invalid_session_token" })).toEqual({
      error: "invalid_session_token",
    });
    expect(plainErrorCodeSchema.options).toContain("invalid_session_token");
  });

  it("refuses left_story without them", () => {
    expect(errorBodySchema.safeParse({ error: "left_story" }).success).toBe(false);
  });

  it("rejects an unknown code", () => {
    expect(errorBodySchema.safeParse({ error: "teapot" }).success).toBe(false);
  });
});

const P256DH = "B".repeat(87);
const AUTH = "a-_".repeat(7) + "A";
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc";

describe("pushSubscriptionSchema", () => {
  it("accepts a subscription as a browser writes it, ignoring other fields", () => {
    const body = { endpoint: ENDPOINT, expirationTime: null, keys: { p256dh: P256DH, auth: AUTH } };

    expect(pushSubscriptionSchema.parse(body)).toEqual({
      endpoint: ENDPOINT,
      keys: { p256dh: P256DH, auth: AUTH },
    });
  });

  it.each([
    ["an http endpoint", { endpoint: "http://fcm.googleapis.com/x" }],
    ["a non-URL endpoint", { endpoint: "not a url" }],
    [
      "an endpoint over 2048 characters",
      { endpoint: `https://fcm.googleapis.com/${"x".repeat(2048)}` },
    ],
    ["a p256dh of the wrong length", { keys: { p256dh: P256DH.slice(1), auth: AUTH } }],
    ["a p256dh that is not base64url", { keys: { p256dh: `+${P256DH.slice(1)}`, auth: AUTH } }],
    ["an auth of the wrong length", { keys: { p256dh: P256DH, auth: `${AUTH}A` } }],
    ["an auth with padding", { keys: { p256dh: P256DH, auth: `${AUTH.slice(2)}==` } }],
    ["no keys", { keys: undefined }],
  ])("rejects %s", (_name, override) => {
    const body = { endpoint: ENDPOINT, keys: { p256dh: P256DH, auth: AUTH }, ...override };

    expect(pushSubscriptionSchema.safeParse(body).success).toBe(false);
  });
});

const accepts = (endpoint: string) =>
  pushSubscriptionSchema.safeParse({ endpoint, keys: { p256dh: P256DH, auth: AUTH } }).success;

describe("pushSubscriptionSchema endpoint host", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
    "https://FCM.GoogleAPIs.com/fcm/send/abc",
  ])("accepts %s", (endpoint) => {
    expect(accepts(endpoint)).toBe(true);
  });

  it.each([
    ["another host", "https://push.example/send/abc"],
    ["a subdomain of an exact host", "https://evil.fcm.googleapis.com/x"],
    ["a suffix without the dot boundary", "https://xpush.apple.com/x"],
    ["the bare Apple domain", "https://push.apple.com/x"],
    ["a lookalike with the host as a prefix", "https://web.push.apple.com.attacker.net/x"],
    ["a lookalike with the suffix inside the name", "https://evilpush.apple.com.attacker.net/x"],
    ["userinfo naming a push host", "https://fcm.googleapis.com@evil.com/"],
    ["userinfo before a push host", "https://evil.com@fcm.googleapis.com/"],
    ["a port", "https://fcm.googleapis.com:8443/x"],
    ["a trailing-dot host", "https://fcm.googleapis.com./x"],
    ["http", "http://fcm.googleapis.com/x"],
  ])("rejects %s", (_name, endpoint) => {
    expect(accepts(endpoint)).toBe(false);
  });
});

describe("myStoriesQuerySchema", () => {
  it("defaults the limit and leaves the cursor out", () => {
    expect(myStoriesQuerySchema.parse({})).toEqual({ limit: MY_STORIES_DEFAULT_LIMIT });
  });

  it.each([
    ["1", 1],
    ["20", 20],
    [String(MY_STORIES_MAX_LIMIT), MY_STORIES_MAX_LIMIT],
  ])("reads a limit of %s", (limit, expected) => {
    expect(myStoriesQuerySchema.parse({ limit }).limit).toBe(expected);
  });

  it.each([
    ["zero", "0"],
    ["one past the maximum", String(MY_STORIES_MAX_LIMIT + 1)],
    ["a fraction", "1.5"],
    ["a sign", "+5"],
    ["leading zeros", "05"],
    ["text", "many"],
    ["empty", ""],
  ])("refuses a limit that is %s", (_name, limit) => {
    expect(myStoriesQuerySchema.safeParse({ limit }).success).toBe(false);
  });

  it("keeps a cursor and refuses an empty one", () => {
    expect(myStoriesQuerySchema.parse({ cursor: "abc" }).cursor).toBe("abc");
    expect(myStoriesQuerySchema.safeParse({ cursor: "" }).success).toBe(false);
  });
});

describe("pushSubscriptionIdSchema", () => {
  it.each([
    ["64 lowercase hex characters", "a".repeat(64), true],
    ["uppercase hex", "A".repeat(64), false],
    ["one character short", "a".repeat(63), false],
    ["a non-hex character", `${"a".repeat(63)}g`, false],
    ["an empty string", "", false],
  ])("on %s", (_name, id, accepted) => {
    expect(pushSubscriptionIdSchema.safeParse(id).success).toBe(accepted);
  });
});

describe("storeAppPushTokenSchema", () => {
  it.each([
    "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]",
    "ExpoPushToken[abc-DEF_123]",
    `ExponentPushToken[${"a".repeat(81)}]`,
  ])("accepts %s", (token) => {
    expect(storeAppPushTokenSchema.safeParse(token).success).toBe(true);
  });

  it.each([
    ["empty brackets", "ExponentPushToken[]"],
    ["another prefix", "OtherPushToken[abc]"],
    ["a trailing suffix", "ExponentPushToken[abc]x"],
    ["a leading space", " ExponentPushToken[abc]"],
    ["whitespace inside the brackets", "ExponentPushToken[a b]"],
    ["a URL", "https://exp.host/ExponentPushToken[abc]"],
    ["a token on another host-like string", "https://evil.example/?t=ExponentPushToken[abc]"],
    ["an empty string", ""],
    ["more than 100 characters", `ExponentPushToken[${"a".repeat(82)}]`],
  ])("rejects %s", (_name, token) => {
    expect(storeAppPushTokenSchema.safeParse(token).success).toBe(false);
  });
});

describe("storeAppPushTokenRequestSchema", () => {
  it("reads the token and ignores other fields", () => {
    expect(
      storeAppPushTokenRequestSchema.parse({ token: "ExponentPushToken[abc]", extra: 1 }),
    ).toEqual({
      token: "ExponentPushToken[abc]",
    });
  });

  it.each([
    ["no token", {}],
    ["a bad token", { token: "nope" }],
  ])("rejects %s", (_name, body) => {
    expect(storeAppPushTokenRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("storeAppPushTokenIdSchema", () => {
  it.each([
    ["64 lowercase hex characters", "a".repeat(64), true],
    ["uppercase hex", "A".repeat(64), false],
    ["one character short", "a".repeat(63), false],
    ["an empty string", "", false],
  ])("on %s", (_name, id, accepted) => {
    expect(storeAppPushTokenIdSchema.safeParse(id).success).toBe(accepted);
  });
});

describe("vapidPublicKeyResponseSchema", () => {
  it("needs a non-empty key", () => {
    expect(vapidPublicKeyResponseSchema.parse({ publicKey: "BKey" })).toEqual({
      publicKey: "BKey",
    });
    expect(vapidPublicKeyResponseSchema.safeParse({ publicKey: "" }).success).toBe(false);
  });
});

describe("blockUserRequestSchema", () => {
  it("accepts a user ID", () => {
    expect(blockUserRequestSchema.parse({ blockedUserId: "u2" })).toEqual({ blockedUserId: "u2" });
  });

  it.each([
    ["no blockedUserId", {}],
    ["an empty blockedUserId", { blockedUserId: "" }],
    ["a blockedUserId that is not a string", { blockedUserId: 7 }],
  ])("refuses a body with %s", (_name, body) => {
    expect(blockUserRequestSchema.safeParse(body).success).toBe(false);
  });
});
