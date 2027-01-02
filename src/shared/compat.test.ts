// Fixtures under fixtures/levelN/ are append-only: never edit them. A change that breaks one is a
// breaking change; bump API_LEVEL and add fixtures/level(N+1)/ instead. Level 5 holds the messages
// of the current API. Level 3 stays so that this file shows what changed since; level 4 changed no
// message.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  blocksResponseSchema,
  blockUserRequestSchema,
  blockUserResponseSchema,
  createLegalDocumentAcceptanceRequestSchema,
  createLegalDocumentAcceptanceResponseSchema,
  createPassageRequestSchema,
  createPassageResponseSchema,
  createStoryRequestSchema,
  createStoryResponseSchema,
  emptyRequestSchema,
  errorBodySchema,
  errorCodeSchema,
  healthResponseSchema,
  joinRequestSchema,
  joinResponseSchema,
  liveMessageSchema,
  meResponseSchema,
  myStoriesResponseSchema,
  pushSubscriptionSchema,
  rejoinRequestSchema,
  saveLastReadPassageRequestSchema,
  skipRequestSchema,
  storyViewSchema,
  suggestionsResponseSchema,
  writingRequestSchema,
} from "./api";
import {
  release1MyStoriesResponseSchema,
  release1StoryViewSchema,
} from "./fixtures/level5/release1Schemas";

const responseSchemas = {
  health: healthResponseSchema,
  createStory: createStoryResponseSchema,
  join: joinResponseSchema,
  createPassage: createPassageResponseSchema,
  me: meResponseSchema,
  meWithMissingLegalDocumentAcceptances: meResponseSchema,
  createLegalDocumentAcceptance: createLegalDocumentAcceptanceResponseSchema,
  storyView: storyViewSchema,
  storyViewWithLastReadPassage: storyViewSchema,
  storyViewWithReservedTurn: storyViewSchema,
  storyViewWithReservedTurnPastItsTime: storyViewSchema,
  myStories: myStoriesResponseSchema,
  myStoriesWithOpeningAuthor: myStoriesResponseSchema,
  myStoriesWithReservedTurn: myStoriesResponseSchema,
  suggestions: suggestionsResponseSchema,
  suggestionsOfOne: suggestionsResponseSchema,
  liveMessage: liveMessageSchema,
  blockUser: blockUserResponseSchema,
  blocks: blocksResponseSchema,
};

// emptyRequestSchema, rejoinRequestSchema and createLegalDocumentAcceptanceRequestSchema are
// strict, so a new field in their requests would reject an old client; the other request schemas
// are tested for what a client of the level still sends.
const requestSchemas = {
  createStory: createStoryRequestSchema,
  join: joinRequestSchema,
  rejoin: rejoinRequestSchema,
  rejoinWithoutCopyrightTerms: rejoinRequestSchema,
  createPassage: createPassageRequestSchema,
  skip: skipRequestSchema,
  pushSubscription: pushSubscriptionSchema,
  empty: emptyRequestSchema,
  blockUser: blockUserRequestSchema,
  createLegalDocumentAcceptance: createLegalDocumentAcceptanceRequestSchema,
  saveLastReadPassage: saveLastReadPassageRequestSchema,
  writing: writingRequestSchema,
};

const responseFixtures = readFixture(5, "responses", z.record(z.string(), z.unknown()));
const requestFixtures = readFixture(5, "requests", z.record(z.string(), z.unknown()));
const errorFixtures = readFixture(5, "errors", z.array(z.unknown()));

describe("level 5 responses", () => {
  it("covers every response the schemas list", () => {
    expect(Object.keys(responseFixtures).toSorted()).toEqual(
      Object.keys(responseSchemas).toSorted(),
    );
  });

  it.each(Object.entries(responseSchemas))("still parses the %s fixture", (name, schema) => {
    expect(schema.safeParse(responseFixtures[name]).success).toBe(true);
  });

  it.each(Object.entries(responseSchemas))(
    "still parses the %s fixture with fields added to every object",
    (name, schema) => {
      expect(schema.safeParse(withAddedFields(responseFixtures[name])).success).toBe(true);
    },
  );

  it("includes a waiting story with no holder, and a page with a cursor", () => {
    const { stories, nextCursor } = myStoriesResponseSchema.parse(responseFixtures["myStories"]);

    expect(stories.some((story) => story.holderName === null && story.endsAt === null)).toBe(true);
    expect(nextCursor).not.toBeNull();
  });
});

describe("level 5 responses with a reserved turn, in the first release of the app", () => {
  it("reads a waiting story until the reservation's time is up, then the next writer's turn", () => {
    const [reserved, pastItsTime] = [
      "storyViewWithReservedTurn",
      "storyViewWithReservedTurnPastItsTime",
    ].map((name) => release1StoryViewSchema.parse(responseFixtures[name]).turn);

    expect(reserved).toEqual({ holderId: null, endsAt: null, version: 2 });
    expect(pastItsTime).toEqual({
      holderId: "p2",
      endsAt: 1_700_087_000_000,
      version: 3,
    });
  });

  it("lists the story as one that waits", () => {
    const { stories } = release1MyStoriesResponseSchema.parse(
      responseFixtures["myStoriesWithReservedTurn"],
    );

    expect(stories).toEqual([
      expect.objectContaining({ holderName: null, isMyTurn: false, endsAt: null }),
    ]);
  });
});

describe("level 5 errors", () => {
  it("has one fixture per code, and more for those whose bodies vary", () => {
    const codes = errorFixtures.map((body) => errorBodySchema.parse(body).error);

    expect(codes.filter((code) => code === "left_story")).toHaveLength(3);
    expect(codes.filter((code) => code === "not_participant")).toHaveLength(2);
    expect(codes.filter((code) => code === "text_not_allowed")).toHaveLength(2);
    expect(new Set(codes).size).toBe(codes.length - 4);
  });

  it("includes client_outdated, and left_story and not_participant with their extra fields", () => {
    const bodies = errorFixtures.map((body) => errorBodySchema.parse(body));

    expect(bodies).toContainEqual({ error: "client_outdated" });
    expect(bodies).toContainEqual({
      error: "left_story",
      displayName: "Ana",
      opening: "Once upon a time.",
    });
    expect(bodies).toContainEqual({
      error: "left_story",
      displayName: "Ana",
      opening: "Once upon a time.",
      openingAuthorId: "u1",
    });
    expect(bodies).toContainEqual({
      error: "not_participant",
      opening: "Once upon a time.",
      openingAuthorId: "u1",
      writerNames: ["Ana", "Ben"],
    });
  });

  it.each(errorFixtures.map((body, index) => [index, body]))(
    "still parses error fixture %d, also with fields added",
    (_index, body) => {
      expect(errorBodySchema.safeParse(body).success).toBe(true);
      expect(errorBodySchema.safeParse(withAddedFields(body)).success).toBe(true);
    },
  );

  it("knows every code the API sends", () => {
    const codes = new Set(errorFixtures.map((body) => errorBodySchema.parse(body).error));

    expect([...codes].toSorted()).toEqual(errorCodeSchema.options.toSorted());
  });
});

describe("level 5 requests", () => {
  it("covers every request the schemas list", () => {
    expect(Object.keys(requestFixtures).toSorted()).toEqual(Object.keys(requestSchemas).toSorted());
  });

  it.each(Object.entries(requestSchemas))("still accepts the %s request", (name, schema) => {
    expect(schema.safeParse(requestFixtures[name]).success).toBe(true);
  });
});

describe("what level 5 changed from level 3", () => {
  const level3Responses = readFixture(3, "responses", z.record(z.string(), z.unknown()));
  const level3Requests = readFixture(3, "requests", z.record(z.string(), z.unknown()));
  const level3Errors = readFixture(3, "errors", z.array(z.unknown()));

  it("still parses every level-3 response", () => {
    const unreadable = Object.entries(responseSchemas)
      .filter(([name]) => name in level3Responses)
      .filter(([name, schema]) => !schema.safeParse(level3Responses[name]).success)
      .map(([name]) => name);

    expect(unreadable).toEqual([]);
  });

  it("refuses a level-3 create and join, which accept no copyright terms", () => {
    const refused = Object.entries(requestSchemas)
      .filter(([name]) => name in level3Requests)
      .filter(([name, schema]) => !schema.safeParse(level3Requests[name]).success)
      .map(([name]) => name);

    expect(refused.toSorted()).toEqual(["createStory", "join"]);
  });

  it("still parses every level-3 error", () => {
    for (const body of level3Errors) {
      expect(errorBodySchema.safeParse(body).success).toBe(true);
    }
  });
});

function readFixture<T>(level: number, name: string, schema: z.ZodType<T>): T {
  const file = path.join(import.meta.dirname, `fixtures/level${String(level)}`, `${name}.json`);

  return schema.parse(JSON.parse(readFileSync(file, "utf8")));
}

// What a newer Worker may add to a response: a field no client of the level knows about.
function withAddedFields(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(withAddedFields);
  }
  if (typeof value === "object" && value !== null) {
    const fields = Object.entries(value).map(([key, field]) => [key, withAddedFields(field)]);

    return { ...Object.fromEntries(fields), addedLater: true };
  }

  return value;
}
