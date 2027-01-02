import { copyrightTermsLegalDocumentAcceptance } from "../stories/legalDocumentAcceptance";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { newStoryState } from "../../shared/turnOrder";
import type { UserRow } from "./rows";
import {
  loadPerUserLegalDocumentAcceptances,
  loadStoryLegalDocumentAcceptances,
  saveLegalDocumentAcceptance,
} from "./legalDocumentAcceptanceRepo";
import { createStory } from "./storyRepo";
import {
  createAnonymousUser,
  findUserByBrowserTokenHash,
  findUserById,
  mergeUserInto,
  saveSuggestionConsent,
} from "./userRepo";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { insertBlock } from "../testing/blocks";
import { displayNameInput, insertUser } from "../testing/users";

describe("userRepo", () => {
  let testEnv: TestEnv;
  let db: Env["DB"];

  beforeAll(async () => {
    testEnv = await createTestEnv();
    db = testEnv.env.DB;
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  it("finds the user a browser token hash names, and null for an unknown one", async () => {
    const created = await createAnonymousUser(db, {
      id: "u1",
      browserTokenHash: "h1",
      createdAt: 1,
    });

    expect(created).toEqual({
      id: "u1",
      displayName: null,
      displayNameKey: null,
      suspendedAt: null,
      suggestionConsentAt: null,
    });
    expect(await findUserByBrowserTokenHash(db, "h1")).toEqual(created);
    expect(await findUserByBrowserTokenHash(db, "unknown")).toBeNull();
  });

  it("returns the existing user when another request created one for the hash first", async () => {
    await createAnonymousUser(db, { id: "first", browserTokenHash: "race", createdAt: 1 });

    const second = await createAnonymousUser(db, {
      id: "second",
      browserTokenHash: "race",
      createdAt: 2,
    });

    expect(second).toEqual({
      id: "first",
      displayName: null,
      displayNameKey: null,
      suspendedAt: null,
      suggestionConsentAt: null,
    });
    const stored = await db.prepare("SELECT id FROM users WHERE browser_token_hash = 'race'").all();
    expect(stored.results).toEqual([{ id: "first" }]);
  });

  async function insertReport(
    id: string,
    reporterId: string,
    passageId: string | null,
    status: "open" | "closed" = "open",
  ) {
    await db
      .prepare(
        `INSERT INTO reports
           (id, reporter_id, story_id, passage_id, suggestion_text, reason, status, created_at)
         VALUES (?, ?, (SELECT story_id FROM passages WHERE id = ?), ?, ?, 'other', ?, 0)`,
      )
      .bind(
        id,
        reporterId,
        passageId ?? "o-mr-author",
        passageId,
        passageId === null ? "A knock." : null,
        status,
      )
      .run();
  }

  describe("mergeUserInto", () => {
    it("moves the passages and keeps the account user's default name", async () => {
      await userWhoStarted(db, "m1-account", "m1a01", "Mia");
      const device = await userWhoStarted(db, "m1-device", "m1d01", "Max");

      await mergeUserInto(db, device, "m1-account");

      expect(await authorsOf(db, "m1d01")).toEqual(["m1-account"]);
      expect((await findUserById(db, "m1-account"))?.displayName).toBe("Mia");
    });

    // The same send can have landed as both users: signed out with its answer lost, then again
    // signed in. Without this the merge would break the unique index on every try.
    it("drops the device user's request ID where the account user has it too", async () => {
      await userWhoStarted(db, "mq-account", "mqa01", "Pip");
      const device = await userWhoStarted(db, "mq-device", "mqd01", "Rae");
      await db
        .prepare("UPDATE passages SET request_id = 'twice' WHERE author_id IN (?, ?)")
        .bind("mq-account", "mq-device")
        .run();

      expect(await mergeUserInto(db, device, "mq-account")).not.toBeNull();

      const requests = await db
        .prepare(
          `SELECT story_id AS storyId, request_id AS requestId FROM passages
           WHERE author_id = 'mq-account' ORDER BY story_id`,
        )
        .all();
      expect(requests.results).toEqual([
        { storyId: "mqa01", requestId: "twice" },
        { storyId: "mqd01", requestId: null },
      ]);
    });

    it("gives the account user the device user's name when it has none", async () => {
      await insertUser(db, "m2-account");
      const device = await userWhoStarted(db, "m2-device", "m2d01", "Nia");

      await mergeUserInto(db, device, "m2-account");

      expect((await findUserById(db, "m2-account"))?.displayName).toBe("Nia");
    });

    // Pins that putting two users together renames nobody: each story goes on showing the name it
    // showed, and where both users had joined, the name of the one still writing there.
    it("keeps the name each story shows, and gives a user one name in a story both had joined", async () => {
      await insertUser(db, "mn-account", "Ada");
      const device = await userWhoStarted(db, "mn-device", "mnd01", "Ben");
      await userWhoStarted(db, "mn-host", "mnh01", "Cal");
      await userWhoStarted(db, "mn-host-2", "mnh02", "Cal");
      const join = (id: string, storyId: string, leftAt: number | null, name: string) =>
        db
          .prepare(
            `INSERT INTO participants
               (id, story_id, position, user_id, joined_at, left_at, display_name, display_name_key)
             VALUES (?, ?, ?, ?, 2, ?, ?, ?)`,
          )
          .bind(
            `${storyId}-${id}`,
            storyId,
            id === "mn-device" ? 2 : 1,
            id,
            leftAt,
            name,
            name.toLowerCase(),
          )
          .run();
      // In the first the account still writes.
      await join("mn-account", "mnh01", null, "Ada");
      await join("mn-device", "mnh01", 3, "Benji");
      // In the second the device still writes.
      await join("mn-account", "mnh02", 3, "Ada L");
      await join("mn-device", "mnh02", null, "Ben K");

      expect(await mergeUserInto(db, device, "mn-account")).not.toBeNull();

      const names = await db
        .prepare(
          `SELECT id, display_name AS name, display_name_key AS key FROM participants
           WHERE user_id = 'mn-account' ORDER BY id`,
        )
        .all();
      expect(names.results).toEqual([
        { id: "mnh01-mn-account", name: "Ada", key: "ada" },
        { id: "mnh01-mn-device", name: "Ada", key: "ada" },
        { id: "mnh02-mn-account", name: "Ben K", key: "ben k" },
        { id: "mnh02-mn-device", name: "Ben K", key: "ben k" },
        { id: "p-mn-device", name: "Ben", key: "ben" },
      ]);
    });

    it("keeps the legal document acceptances of both users", async () => {
      await insertUser(db, "m5-account");
      const device = await userWhoStarted(db, "m5-device", "m5d01", "Lou");
      await userWhoStarted(db, "m5-other", "m5a01", "Ola");
      const give = (userId: string, id: string, storyId: string | null) =>
        saveLegalDocumentAcceptance(db, {
          id,
          userId,
          legalDocumentId: storyId === null ? "terms-of-service" : "copyright-terms/equal-shares",
          version: 1,
          storyId,
          acceptedAt: 1,
        });
      await give("m5-account", "m5-account-terms", null);
      await give("m5-account", "m5-account-story", "m5a01");
      await give("m5-device", "m5-device-terms", null);
      await give("m5-device", "m5-device-story", "m5d01");

      expect(await mergeUserInto(db, device, "m5-account")).not.toBeNull();

      expect(await loadPerUserLegalDocumentAcceptances(db, "m5-account")).toHaveLength(2);
      expect(await loadStoryLegalDocumentAcceptances(db, "m5-account", "m5a01")).toHaveLength(1);
      // The device user's own, and the one written when they started the story.
      expect(await loadStoryLegalDocumentAcceptances(db, "m5-account", "m5d01")).toHaveLength(2);
    });

    // Pins that only the account user's answer survives a merge. A yes on the device would
    // otherwise undo a withdrawal made on the account.
    it.each([
      { title: "the device user", device: 5, account: null, kept: null },
      { title: "the account user", device: null, account: 7, kept: 7 },
      { title: "both, the device first", device: 5, account: 7, kept: 7 },
      { title: "both, the account first", device: 7, account: 5, kept: 5 },
      { title: "neither", device: null, account: null, kept: null },
    ])(
      "keeps the account's suggestion consent, with a yes from $title",
      async ({ title, device, account, kept }) => {
        const [from, into] = [`consent-device ${title}`, `consent-account ${title}`];
        await insertUser(db, into);
        const read = await createAnonymousUser(db, {
          id: from,
          browserTokenHash: from,
          createdAt: 1,
        });
        // Saved after `from` was read, as a request on the device can while the merge runs.
        if (device !== null) {
          await saveSuggestionConsent(db, from, device);
        }
        if (account !== null) {
          await saveSuggestionConsent(db, into, account);
        }

        expect(await mergeUserInto(db, read, into)).not.toBeNull();

        expect((await findUserById(db, into))?.suggestionConsentAt).toBe(kept);
      },
    );

    // Pins that a yes for a user a merge has just deleted is not reported as saved.
    it("saves no suggestion consent for a user that is not there", async () => {
      expect(await saveSuggestionConsent(db, "nobody", 1)).toBe(false);
    });

    it("changes nothing when repeated", async () => {
      await userWhoStarted(db, "m3-account", "m3a01", "Oli");
      const device = await userWhoStarted(db, "m3-device", "m3d01", "Pat");
      expect(await mergeUserInto(db, device, "m3-account")).not.toBeNull();

      expect(await mergeUserInto(db, device, "m3-account")).toBeNull();

      expect(await authorsOf(db, "m3d01")).toEqual(["m3-account"]);
      expect((await findUserById(db, "m3-account"))?.displayName).toBe("Oli");
    });

    // A join or start can name the device user after the route read it. Merging the stale row
    // would delete the user and its new name with it, and leave the account user with no name.
    it("refuses a device user named after it was read, and merges once it is read again", async () => {
      await insertUser(db, "m4-account");
      const stale = await userWhoStarted(db, "m4-device", "m4d01", "Pat");
      await saveLegalDocumentAcceptance(db, {
        id: "m4-acceptance",
        userId: "m4-device",
        legalDocumentId: "terms-of-service",
        version: 1,
        storyId: null,
        acceptedAt: 1,
      });
      await db
        .prepare("UPDATE users SET display_name = 'Quin', display_name_key = 'quin' WHERE id = ?")
        .bind("m4-device")
        .run();

      expect(await mergeUserInto(db, stale, "m4-account")).toBeNull();
      expect(await authorsOf(db, "m4d01")).toEqual(["m4-device"]);
      expect(await loadPerUserLegalDocumentAcceptances(db, "m4-device")).toHaveLength(1);
      expect((await findUserById(db, "m4-device"))?.displayName).toBe("Quin");

      const fresh = await userOf(db, "m4-device");
      expect(await mergeUserInto(db, fresh, "m4-account")).not.toBeNull();
      expect(await authorsOf(db, "m4d01")).toEqual(["m4-account"]);
      expect(await loadPerUserLegalDocumentAcceptances(db, "m4-device")).toEqual([]);
      expect(await loadPerUserLegalDocumentAcceptances(db, "m4-account")).toEqual([
        { legalDocumentId: "terms-of-service", version: 1 },
      ]);
      expect((await findUserById(db, "m4-account"))?.displayName).toBe("Quin");
    });

    it("moves the merged-away user's reports, and drops one of a passage both reported", async () => {
      await userWhoStarted(db, "mr-author", "mra01", "Rex");
      const device = await insertedUser(db, "mr-device");
      await insertUser(db, "mr-account");
      // Two of suggestions, which no rule of one per passage may drop.
      await insertReport("mr-moved", "mr-device", null);
      await insertReport("mr-moved-too", "mr-device", null);
      await insertReport("mr-dropped", "mr-device", "o-mr-author");
      await insertReport("mr-kept", "mr-account", "o-mr-author");

      expect(await mergeUserInto(db, device, "mr-account")).not.toBeNull();

      const reports = await db
        .prepare(
          "SELECT id, reporter_id AS reporterId FROM reports WHERE id LIKE 'mr-%' ORDER BY id",
        )
        .all();
      expect(reports.results).toEqual([
        { id: "mr-kept", reporterId: "mr-account" },
        { id: "mr-moved", reporterId: "mr-account" },
        { id: "mr-moved-too", reporterId: "mr-account" },
      ]);
    });

    // Pins that a merge never takes a report off the owner's list.
    it.each([
      { open: "device", tag: "kd" },
      { open: "account", tag: "ka" },
    ])("keeps the open report when the $open user's is the open one", async ({ open, tag }) => {
      await userWhoStarted(db, `${tag}-author`, `${tag}001`, `Rex ${tag}`);
      const device = await insertedUser(db, `${tag}-device`);
      await insertUser(db, `${tag}-account`);
      const passageId = `o-${tag}-author`;
      await insertReport(
        `${tag}-by-device`,
        device.id,
        passageId,
        open === "device" ? "open" : "closed",
      );
      await insertReport(
        `${tag}-by-account`,
        `${tag}-account`,
        passageId,
        open === "account" ? "open" : "closed",
      );

      await mergeUserInto(db, device, `${tag}-account`);

      const reports = await db
        .prepare("SELECT id, reporter_id AS reporterId, status FROM reports WHERE passage_id = ?")
        .bind(passageId)
        .all();
      expect(reports.results).toEqual([
        { id: `${tag}-by-${open}`, reporterId: `${tag}-account`, status: "open" },
      ]);
    });

    describe("blocks", () => {
      it("moves the merged-away user's blocks to the account user, and drops one that would repeat or block the user on itself", async () => {
        const device = await insertedUser(db, "mb-device");
        for (const id of ["mb-account", "mb-made", "mb-against", "mb-repeat"]) {
          await insertUser(db, id);
        }
        await insertBlock(db, {
          id: "mb-moved-made",
          userId: "mb-device",
          blockedUserId: "mb-made",
          createdAt: 0,
        });
        await insertBlock(db, {
          id: "mb-moved-against",
          userId: "mb-against",
          blockedUserId: "mb-device",
          createdAt: 0,
        });
        await insertBlock(db, {
          id: "mb-kept-made",
          userId: "mb-account",
          blockedUserId: "mb-repeat",
          createdAt: 0,
        });
        await insertBlock(db, {
          id: "mb-dropped-made",
          userId: "mb-device",
          blockedUserId: "mb-repeat",
          createdAt: 0,
        });
        await insertBlock(db, {
          id: "mb-kept-against",
          userId: "mb-repeat",
          blockedUserId: "mb-account",
          createdAt: 0,
        });
        await insertBlock(db, {
          id: "mb-dropped-against",
          userId: "mb-repeat",
          blockedUserId: "mb-device",
          createdAt: 0,
        });
        await insertBlock(db, {
          id: "mb-self-made",
          userId: "mb-device",
          blockedUserId: "mb-account",
          createdAt: 0,
        });
        await insertBlock(db, {
          id: "mb-self-against",
          userId: "mb-account",
          blockedUserId: "mb-device",
          createdAt: 0,
        });

        expect(await mergeUserInto(db, device, "mb-account")).not.toBeNull();

        expect(await blocksOf(db, "mb-moved-made")).toEqual([
          { userId: "mb-account", blockedUserId: "mb-made" },
        ]);
        expect(await blocksOf(db, "mb-moved-against")).toEqual([
          { userId: "mb-against", blockedUserId: "mb-account" },
        ]);
        expect(await blocksOf(db, "mb-kept-made")).toEqual([
          { userId: "mb-account", blockedUserId: "mb-repeat" },
        ]);
        expect(await blocksOf(db, "mb-kept-against")).toEqual([
          { userId: "mb-repeat", blockedUserId: "mb-account" },
        ]);
        expect(await blocksOf(db, "mb-dropped-made")).toEqual([]);
        expect(await blocksOf(db, "mb-dropped-against")).toEqual([]);
        expect(await blocksOf(db, "mb-self-made")).toEqual([]);
        expect(await blocksOf(db, "mb-self-against")).toEqual([]);
        expect(await findUserByBrowserTokenHash(db, "hash-of-mb-device")).toBeNull();
      });

      it("leaves every block alone when the merge is refused for a name given after the read", async () => {
        const stale = await insertedUser(db, "mb5-device");
        await insertUser(db, "mb5-account");
        await insertUser(db, "mb5-other");
        await insertBlock(db, {
          id: "mb5-block",
          userId: "mb5-device",
          blockedUserId: "mb5-other",
          createdAt: 0,
        });
        await insertBlock(db, {
          id: "mb5-duplicate",
          userId: "mb5-account",
          blockedUserId: "mb5-other",
          createdAt: 0,
        });
        await db
          .prepare("UPDATE users SET display_name = 'Rae', display_name_key = 'rae' WHERE id = ?")
          .bind("mb5-device")
          .run();

        expect(await mergeUserInto(db, stale, "mb5-account")).toBeNull();

        expect(await blocksOf(db, "mb5-block")).toEqual([
          { userId: "mb5-device", blockedUserId: "mb5-other" },
        ]);
        expect(await blocksOf(db, "mb5-duplicate")).toEqual([
          { userId: "mb5-account", blockedUserId: "mb5-other" },
        ]);
      });
    });
  });
});

// A user who starts a story gets the name and writes the opening passage.
async function userWhoStarted(
  db: Env["DB"],
  id: string,
  storyId: string,
  name: string,
): Promise<UserRow> {
  await insertUser(db, id);
  await createStory(db, {
    storyId,
    now: 1,
    state: newStoryState(),
    creator: { id: `p-${id}`, position: 0, userId: id },
    displayName: displayNameInput(name),
    opening: { id: `o-${id}`, text: "Once." },
    legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance(id, storyId, 1),
  });

  return userOf(db, id);
}

async function authorsOf(db: Env["DB"], storyId: string): Promise<string[]> {
  const result = await db
    .prepare("SELECT author_id AS authorId FROM passages WHERE story_id = ?")
    .bind(storyId)
    .all();

  return z
    .array(z.object({ authorId: z.string() }))
    .parse(result.results)
    .map((row) => row.authorId);
}

async function insertedUser(db: Env["DB"], id: string): Promise<UserRow> {
  await insertUser(db, id);

  return userOf(db, id);
}

async function userOf(db: Env["DB"], id: string): Promise<UserRow> {
  const user = await findUserByBrowserTokenHash(db, `hash-of-${id}`);
  if (user === null) {
    throw new Error(`User ${id} missing`);
  }

  return user;
}

async function blocksOf(db: Env["DB"], id: string): Promise<unknown[]> {
  const result = await db
    .prepare("SELECT user_id AS userId, blocked_user_id AS blockedUserId FROM blocks WHERE id = ?")
    .bind(id)
    .all();

  return result.results;
}
