import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { newStoryState } from "../../shared/turnOrder";
import {
  addParticipant,
  appendPassage,
  createStory,
  leaveStory,
  loadLinkCardOpening,
  loadNamesInStories,
  loadStory,
  loadStoryWithPassages,
  renameUser,
  saveLastReadPassage,
  type Db,
} from "./storyRepo";
import { copyrightTermsLegalDocumentAcceptance } from "../stories/legalDocumentAcceptance";
import { findUserById } from "./userRepo";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { displayNameInput, insertUser } from "../testing/users";

describe("storyRepo", () => {
  let testEnv: TestEnv;
  let emptyBatches: Db;

  beforeAll(async () => {
    testEnv = await createTestEnv();
    // A database whose batches come back with no results, as if D1 dropped them.
    emptyBatches = {
      prepare: (query) => testEnv.env.DB.prepare(query),
      batch: () => Promise.resolve([]),
    };
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  it("fails fast when a read batch returns fewer results than statements", async () => {
    await expect(loadStory(emptyBatches, "abc12")).rejects.toThrow(
      "D1 batch returned no result at index 0",
    );
  });

  it("fails fast when a write batch returns no result for the guarded update", async () => {
    await expect(
      appendPassage(emptyBatches, {
        storyId: "abc12",
        loadedVersion: 0,
        next: newStoryState(),
        passage: {
          id: "c",
          authorId: "u",
          text: "Hi.",
          startsParagraph: false,
          createdAt: 0,
        },
      }),
    ).rejects.toThrow("D1 batch returned no result at index 1");
  });

  it("takes a participant who has left out of the turn order but keeps their row", async () => {
    await insertUser(testEnv.env.DB, "u0");
    await insertUser(testEnv.env.DB, "u1", "Ben");
    const creator = { id: "p0", position: 0, userId: "u0" };
    await createStory(testEnv.env.DB, {
      storyId: "lv001",
      now: 1,
      state: newStoryState(),
      creator,
      displayName: displayNameInput("Ana"),
      opening: { id: "c0", text: "Once." },
      legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance("u0", "lv001", 1),
    });
    await testEnv.env.DB.prepare(
      `INSERT INTO participants (id, story_id, position, user_id, joined_at, left_at)
       VALUES ('p1', 'lv001', 1, 'u1', 2, 3)`,
    ).run();

    const loaded = await loadStory(testEnv.env.DB, "lv001");

    expect(loaded?.participants.map(({ id }) => id)).toEqual(["p0", "p1"]);
    expect(loaded?.activeParticipants.map(({ id }) => id)).toEqual(["p0"]);
    expect(loaded?.state.participantPositions).toEqual([0]);
    expect(loaded?.nextPosition).toBe(2);
  });

  // Every first visit to a story's page pays for this query, and D1 bills the rows it reads, so a
  // starter with many stories must cost no more than one with a single story.
  it("reads no more rows for a link card when the starter is in many stories", async () => {
    const db = testEnv.env.DB;
    const start = async (storyId: string, userId: string) => {
      await createStory(db, {
        storyId,
        now: 1,
        state: newStoryState(),
        creator: { id: `${storyId}-p0`, position: 0, userId },
        displayName: displayNameInput("Ana"),
        opening: { id: `${storyId}-o0`, text: "Once." },
        legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance(userId, storyId, 1),
      });
    };
    const rowsRead = async (storyId: string) => {
      let query = "";
      await loadLinkCardOpening(
        {
          prepare: (sql) => {
            query = sql;
            return db.prepare(sql);
          },
          batch: (statements) => db.batch(statements),
        },
        storyId,
      );
      return (await db.prepare(query).bind(storyId).all()).meta.rows_read;
    };
    await insertUser(db, "card-once");
    await insertUser(db, "card-often");
    await start("cd000", "card-once");
    for (let story = 1; story <= 20; story += 1) {
      await start(`cd${String(story).padStart(3, "0")}`, "card-often");
    }

    expect(await rowsRead("cd001")).toBe(await rowsRead("cd000"));
  });

  describe("the last read passage", () => {
    // A save can arrive after the route has checked the caller and a leave has since gone through.
    it("stores nothing for a participant who has left", async () => {
      await twoParticipants(testEnv.env.DB, "lr001", 3);

      await saveLastReadPassage(testEnv.env.DB, "lr001", "lr001-p1", "lr001-o0");

      expect(await places(testEnv.env.DB, "lr001")).toEqual([null, null]);
    });

    it("is not carried over by a leave of a story that moved on", async () => {
      const db = testEnv.env.DB;
      await twoParticipants(db, "lr002", null);
      await saveLastReadPassage(db, "lr002", "lr002-p1", "lr002-o0");

      const left = await leaveStory(db, {
        storyId: "lr002",
        loadedVersion: 7,
        next: newStoryState(),
        participantId: "lr002-p1",
        leftAt: 3,
        carryLastReadToId: "lr002-p0",
      });

      expect(left).toBe(false);
      expect(await places(db, "lr002")).toEqual([null, "lr002-o0"]);
    });
  });

  describe("names", () => {
    it("takes a name once in a story, a leaver's included, and frees it nowhere else", async () => {
      const db = testEnv.env.DB;
      await storyBy(db, "nm001");
      await storyBy(db, "nm002", "Cal");
      await insertUser(db, "nm-ben");
      await insertUser(db, "nm-late");
      expect(await add(db, "nm001", "nm-ben", displayNameInput("Ben"))).toBe(true);
      await db.prepare("UPDATE participants SET left_at = 9 WHERE id = 'nm001-p1'").run();

      expect(await add(db, "nm001", "nm-late", displayNameInput("BEN"))).toBe(false);
      expect(await add(db, "nm002", "nm-late", displayNameInput("BEN"))).toBe(true);

      expect((await namesIn(db, "nm001")).writers).toEqual(["Ana", "Ben"]);
      expect((await loadStory(db, "nm001"))?.state.turnVersion).toBe(1);
      expect((await findUserById(db, "nm-late"))?.displayName).toBe("BEN");
    });

    // The previous Worker adds participants with no name of their own while a deploy goes out.
    it("shows and holds the default name of a row with none, and keeps it there after a change of default", async () => {
      const db = testEnv.env.DB;
      await storyBy(db, "nm003");
      await insertUser(db, "nm-old", "Old");
      await insertUser(db, "nm-other");
      await db
        .prepare(
          `INSERT INTO participants (id, story_id, position, user_id, joined_at)
           VALUES ('nm003-p1', 'nm003', 1, 'nm-old', 2)`,
        )
        .run();
      expect((await namesIn(db, "nm003")).writers).toEqual(["Ana", "Old"]);
      expect(await add(db, "nm003", "nm-other", displayNameInput("old"))).toBe(false);

      const renamed = await renameUser(
        db,
        "nm-old",
        displayNameInput("New", "this_and_future_stories"),
      );

      expect(renamed).toBe(true);
      expect((await namesIn(db, "nm003")).writers).toEqual(["Ana", "Old"]);
      expect((await findUserById(db, "nm-old"))?.displayName).toBe("New");
    });

    it("renames a user in each story where the name is free, beside what they wrote", async () => {
      const db = testEnv.env.DB;
      const ana = await storyBy(db, "nm004", "Ana");
      await storyBy(db, "nm005", "Tom");
      await add(db, "nm005", ana, displayNameInput("Annie"));

      expect(await renameUser(db, ana, displayNameInput("Tom", "all_stories"))).toBe(true);

      expect(await namesIn(db, "nm004")).toEqual({ writers: ["Tom"], authors: ["Tom"] });
      expect((await namesIn(db, "nm005")).writers).toEqual(["Tom", "Annie"]);
      expect(await loadNamesInStories(db, ana)).toEqual([
        {
          storyId: "nm005",
          turnVersion: 1,
          displayName: "Annie",
          displayNameKey: "annie",
          openingAuthorId: "nm005-ana",
          opening: "Once in nm005.",
          openingRemoved: false,
        },
        {
          storyId: "nm004",
          turnVersion: 0,
          displayName: "Tom",
          displayNameKey: "tom",
          openingAuthorId: ana,
          opening: "Once in nm004.",
          openingRemoved: false,
        },
      ]);
      // A change of capitals is not a clash with oneself.
      await renameUser(db, ana, displayNameInput("TOM", "all_stories"));
      expect((await namesIn(db, "nm004")).writers).toEqual(["TOM"]);
    });

    // A join that is refused must leave every other story, and the default name, as they were.
    it("carries a name from a join to the other stories, and only once the join is written", async () => {
      const db = testEnv.env.DB;
      const ana = await storyBy(db, "nm006", "Ana");
      await storyBy(db, "nm007", "Ana");
      const everywhere = displayNameInput("Ana", "all_stories");

      expect(await add(db, "nm007", ana, everywhere)).toBe(false);
      await renameUser(db, ana, displayNameInput("Zoe", "this_and_future_stories"));
      expect(await add(db, "nm007", ana, displayNameInput("Ana", "all_stories"))).toBe(false);
      expect((await findUserById(db, ana))?.displayName).toBe("Zoe");

      expect(await add(db, "nm007", ana, displayNameInput("Kit", "all_stories"))).toBe(true);
      expect((await namesIn(db, "nm006")).writers).toEqual(["Kit"]);
      expect((await findUserById(db, ana))?.displayName).toBe("Kit");
    });

    it("renames nobody who is suspended", async () => {
      const db = testEnv.env.DB;
      const ana = await storyBy(db, "nm008");
      await db.prepare("UPDATE users SET suspended_at = 1 WHERE id = ?").bind(ana).run();

      expect(await renameUser(db, ana, displayNameInput("Tom", "all_stories"))).toBe(false);

      expect((await namesIn(db, "nm008")).writers).toEqual(["Ana"]);
      expect((await findUserById(db, ana))?.displayName).toBe("Ana");
    });
  });
});

// A story by a user of its own, called `name`.
async function storyBy(db: D1Database, storyId: string, name = "Ana"): Promise<string> {
  const userId = `${storyId}-ana`;
  await insertUser(db, userId);
  await createStory(db, {
    storyId,
    now: 1,
    state: newStoryState(),
    creator: { id: `${storyId}-p0`, position: 0, userId },
    displayName: displayNameInput(name),
    opening: { id: `${storyId}-o0`, text: `Once in ${storyId}.` },
    legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance(userId, storyId, 1),
  });

  return userId;
}

// Adds a writer with no check first, so that only the repo's own test of the name can refuse them.
async function add(
  db: D1Database,
  storyId: string,
  userId: string,
  displayName: ReturnType<typeof displayNameInput>,
): Promise<boolean> {
  const loaded = await loadStory(db, storyId);
  if (loaded === null) {
    throw new Error("story missing");
  }
  const { nextPosition, state } = loaded;

  return addParticipant(db, {
    storyId,
    loadedVersion: state.turnVersion,
    next: { ...state, turnVersion: state.turnVersion + 1 },
    participant: { id: `${storyId}-p${String(nextPosition)}`, position: nextPosition, userId },
    displayName,
    joinedAt: 1 + nextPosition,
    legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance(userId, storyId, 2),
  });
}

async function namesIn(db: D1Database, storyId: string) {
  const found = await loadStoryWithPassages(db, storyId);

  return {
    writers: found?.loaded.participants.map(({ displayName }) => displayName),
    authors: found?.passages.map(({ authorName }) => authorName),
  };
}

// Ana wrote the opening of `storyId`; `${storyId}-p1` is a second participant.
async function twoParticipants(db: D1Database, storyId: string, leftAt: number | null) {
  await insertUser(db, `${storyId}-ana`);
  await insertUser(db, `${storyId}-ben`);
  await createStory(db, {
    storyId,
    now: 1,
    state: newStoryState(),
    creator: { id: `${storyId}-p0`, position: 0, userId: `${storyId}-ana` },
    displayName: displayNameInput("Ana"),
    opening: { id: `${storyId}-o0`, text: "Once." },
    legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance(`${storyId}-ana`, storyId, 1),
  });
  await db
    .prepare(
      `INSERT INTO participants (id, story_id, position, user_id, joined_at, left_at)
       VALUES (?, ?, 1, ?, 2, ?)`,
    )
    .bind(`${storyId}-p1`, storyId, `${storyId}-ben`, leftAt)
    .run();
}

async function places(db: D1Database, storyId: string): Promise<(string | null)[]> {
  const result = await db
    .prepare(
      `SELECT last_read_passage_id AS place FROM participants
     WHERE story_id = ? ORDER BY position`,
    )
    .bind(storyId)
    .all();

  return z
    .array(z.object({ place: z.string().nullable() }))
    .parse(result.results)
    .map(({ place }) => place);
}
