import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { newStoryState } from "../../shared/turnOrder";
import { MAX_PARTICIPANTS } from "../../shared/validation";
import { copyrightTermsLegalDocumentAcceptance } from "../stories/legalDocumentAcceptance";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { displayNameInput, insertUser } from "../testing/users";
import { createBlock } from "./blockRepo";
import { eraseUser, recordDeletedClerkUser } from "./deletionRepo";
import { saveLegalDocumentAcceptance } from "./legalDocumentAcceptanceRepo";
import { savePushSubscription } from "./pushRepo";
import { restorePassage } from "./removalRepo";
import { createReport, createSuggestionReport } from "./reportRepo";
import { saveStoreAppPushToken } from "./storeAppPushTokenRepo";
import {
  addParticipant,
  appendPassage,
  createStory,
  loadMyStories,
  loadStory,
  loadStoryWithPassages,
  rejoinStory,
  saveLastReadPassage,
} from "./storyRepo";
import { reserveSuggestion } from "./suggestionRepo";
import {
  attachAccount,
  createAccountUser,
  mergeUserInto,
  saveSuggestionConsent,
  suspendUser,
  unsuspendUser,
  withdrawSuggestionConsent,
} from "./userRepo";

const NOW = 1_000;

describe("deletionRepo", () => {
  let testEnv: TestEnv;
  let db: D1Database;

  beforeAll(async () => {
    testEnv = await createTestEnv();
    db = testEnv.env.DB;
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  // A story by `kept` that `gone` joined, wrote in and left, so that `gone` may be erased.
  async function seed(suffix: string) {
    const gone = await insertUser(db, `gone-${suffix}`, `Gone ${suffix}`);
    const kept = await insertUser(db, `kept-${suffix}`, `Kept ${suffix}`);
    const storyId = `${suffix}00000`.slice(0, 5);
    const opening = `opening-${suffix}`;
    await createStory(db, {
      storyId,
      now: 1,
      state: newStoryState(),
      creator: { id: `p-kept-${suffix}`, position: 0, userId: kept },
      displayName: displayNameInput(`Kept ${suffix}`),
      opening: { id: opening, text: "Once." },
      legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance(kept, storyId, 1),
    });
    await db.batch(
      [
        `INSERT INTO participants (id, story_id, position, user_id, joined_at, left_at,
             display_name, display_name_key)
           VALUES ('p-gone-${suffix}', '${storyId}', 1, '${gone}', 2, 3, 'Gone', 'gone')`,
        `INSERT INTO passages (id, story_id, author_id, seq, text, created_at)
           VALUES ('theirs-${suffix}', '${storyId}', '${gone}', 2, 'Theirs.', 2)`,
      ].map((sql) => db.prepare(sql)),
    );

    return { gone, kept, storyId, opening, theirs: `theirs-${suffix}` };
  }

  const erase = (userId: string, now = NOW): Promise<boolean> =>
    eraseUser(db, { userId, now, deletedClerkUser: null });

  const count = async (sql: string, ...values: unknown[]): Promise<number> =>
    (
      await db
        .prepare(sql)
        .bind(...values)
        .all()
    ).results.length;

  it("erases nothing while the user is still writing in a story", async () => {
    const { kept } = await seed("act");

    expect(
      await eraseUser(db, {
        userId: kept,
        now: NOW,
        deletedClerkUser: { clerkUserIdHash: "hash-act", deletedOn: 0 },
      }),
    ).toBe(false);

    expect(await count("SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL", kept)).toBe(1);
    expect(await count("SELECT 1 FROM passages WHERE author_id = ? AND text = 'Once.'", kept)).toBe(
      1,
    );
    expect(await count("SELECT 1 FROM legal_document_acceptances WHERE user_id = ?", kept)).toBe(1);
    expect(
      await count("SELECT 1 FROM deleted_clerk_users WHERE clerk_user_id_hash = 'hash-act'"),
    ).toBe(0);
  });

  it("empties the user and their passages, and keeps the time of an earlier removal", async () => {
    const { gone, theirs, storyId } = await seed("emp");
    await db
      .prepare(
        `INSERT INTO passages (id, story_id, author_id, seq, text, created_at, removed_at)
         VALUES ('earlier', ?, ?, 3, 'Rude.', 2, 7)`,
      )
      .bind(storyId, gone)
      .run();
    await db
      .prepare("UPDATE users SET suspended_at = 5, suggestion_consent_at = 6 WHERE id = ?")
      .bind(gone)
      .run();

    await db.prepare("UPDATE passages SET request_id = id WHERE author_id = ?").bind(gone).run();

    expect(await erase(gone)).toBe(true);
    expect(await erase(gone, NOW + 1)).toBe(true);

    const user = await db.prepare("SELECT * FROM users WHERE id = ?").bind(gone).all();
    expect(user.results).toEqual([
      {
        id: gone,
        clerk_user_id: null,
        browser_token_hash: null,
        created_at: 0,
        display_name: null,
        display_name_key: null,
        suspended_at: null,
        suggestion_consent_at: null,
        deleted_at: NOW,
      },
    ]);
    const passages = await db
      .prepare(
        `SELECT id, text, removed_at AS removedAt, request_id AS requestId FROM passages
         WHERE author_id = ? ORDER BY seq`,
      )
      .bind(gone)
      .all();
    expect(passages.results).toEqual([
      { id: theirs, text: "", removedAt: NOW, requestId: null },
      { id: "earlier", text: "", removedAt: 7, requestId: null },
    ]);
  });

  it("deletes what belongs to the user and the reports about their passages, and no one else's", async () => {
    const { gone, kept, storyId, opening, theirs } = await seed("del");
    await db.batch(
      [
        `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at)
           VALUES ('e-${gone}', '${gone}', 'k', 'a', 1), ('e-${kept}', '${kept}', 'k', 'a', 1)`,
        `INSERT INTO store_app_push_tokens (token, user_id, created_at)
           VALUES ('t-${gone}', '${gone}', 1), ('t-${kept}', '${kept}', 1)`,
        `INSERT INTO blocks (id, user_id, blocked_user_id, created_at)
           VALUES ('b-made', '${gone}', '${kept}', 1), ('b-held', '${kept}', '${gone}', 1)`,
        `INSERT INTO suggestion_requests (id, participant_id, created_at)
           VALUES ('q-gone', 'p-gone-del', 1), ('q-kept', 'p-kept-del', 1)`,
        `INSERT INTO legal_document_acceptances
           (id, user_id, legal_document_id, version, accepted_at)
           VALUES ('l-gone', '${gone}', 'terms-of-service', 1, 1)`,
        `INSERT INTO reports (id, reporter_id, story_id, passage_id, reason, status, created_at)
           VALUES ('r-by', '${gone}', '${storyId}', '${opening}', 'other', 'open', 1),
                  ('r-about', '${kept}', '${storyId}', '${theirs}', 'other', 'closed', 1)`,
        `UPDATE participants SET last_read_passage_id = '${opening}' WHERE id = 'p-gone-del'`,
      ].map((sql) => db.prepare(sql)),
    );

    await erase(gone);

    const owned = await db.batch(
      [
        "SELECT endpoint AS id FROM push_subscriptions WHERE endpoint LIKE '%del%'",
        "SELECT token AS id FROM store_app_push_tokens WHERE token LIKE '%del%'",
        "SELECT id FROM blocks WHERE id LIKE 'b-%'",
        "SELECT id FROM suggestion_requests WHERE id LIKE 'q-%'",
        "SELECT id FROM legal_document_acceptances WHERE id = 'l-gone'",
        "SELECT id FROM reports WHERE id LIKE 'r-%'",
        "SELECT id FROM participants WHERE last_read_passage_id IS NOT NULL",
      ].map((sql) => db.prepare(sql)),
    );
    expect(owned.map((result) => result.results)).toEqual([
      [{ id: `e-${kept}` }],
      [{ id: `t-${kept}` }],
      [],
      [{ id: "q-kept" }],
      [],
      [],
      [],
    ]);
  });

  // Every write a request could still be making with the user it read before the deletion.
  it("refuses every write for an erased user", async () => {
    const { gone, kept, storyId, opening, theirs } = await seed("ref");
    await erase(gone);
    const loaded = await loadStory(db, storyId);
    const version = loaded?.state.turnVersion ?? -1;
    const next = { ...newStoryState(), turnVersion: version + 1 };
    const acceptance = copyrightTermsLegalDocumentAcceptance(gone, storyId, NOW);
    const joiner = { id: "p-late", position: 9, userId: gone };

    expect(
      await createStory(db, {
        storyId: "late0",
        now: NOW,
        state: newStoryState(),
        creator: joiner,
        displayName: displayNameInput("Late"),
        opening: { id: "late-opening", text: "Late." },
        legalDocumentAcceptance: acceptance,
      }),
    ).toBe("refused");
    expect(
      await addParticipant(db, {
        storyId,
        loadedVersion: version,
        next,
        placeLimit: MAX_PARTICIPANTS,
        participant: joiner,
        displayName: displayNameInput("Late"),
        joinedAt: NOW,
        legalDocumentAcceptance: acceptance,
      }),
    ).toBe(false);
    expect(
      await appendPassage(db, {
        storyId,
        loadedVersion: version,
        next,
        passage: {
          id: "late-passage",
          authorId: gone,
          text: "Late.",
          startsParagraph: false,
          createdAt: NOW,
        },
      }),
    ).toBe(false);
    expect(
      await rejoinStory(db, {
        storyId,
        loadedVersion: version,
        next,
        placeLimit: MAX_PARTICIPANTS,
        participantId: "p-gone-ref",
        position: 9,
        legalDocumentAcceptance: acceptance,
      }),
    ).toBe(false);
    expect(await saveSuggestionConsent(db, gone, NOW)).toBe(false);
    expect(await withdrawSuggestionConsent(db, gone)).toBe(false);
    expect(await suspendUser(db, gone, NOW)).toBe(false);
    expect(await unsuspendUser(db, gone)).toBe(false);
    expect(await saveLegalDocumentAcceptance(db, { ...acceptance, storyId: null })).toBe(false);
    await savePushSubscription(db, {
      endpoint: "late-endpoint",
      userId: gone,
      p256dh: "k",
      auth: "a",
      createdAt: NOW,
    });
    await saveStoreAppPushToken(db, { token: "late-token", userId: gone, createdAt: NOW });
    const block = { id: "late-block", createdAt: NOW };
    expect(await createBlock(db, { ...block, userId: gone, blockedUserId: kept })).toBeNull();
    expect(await createBlock(db, { ...block, userId: kept, blockedUserId: gone })).toBeNull();
    expect(
      await createReport(db, {
        id: "late-report",
        reporterId: gone,
        storyId,
        passageId: opening,
        reason: "other",
        createdAt: NOW,
      }),
    ).toBeNull();
    expect(
      await createSuggestionReport(db, {
        id: "late-suggestion-report",
        reporterId: gone,
        storyId,
        suggestionText: "A knock.",
        reason: "other",
        createdAt: NOW,
        windowMs: 10,
        limit: 3,
      }),
    ).toBe(false);
    expect(
      await reserveSuggestion(db, {
        id: "late-request",
        participantId: "p-gone-ref",
        now: NOW,
        windowMs: 10,
        limit: 3,
      }),
    ).toBe(false);
    await saveLastReadPassage(db, storyId, "p-gone-ref", opening);
    expect(
      await count(
        "SELECT 1 FROM participants WHERE last_read_passage_id IS NOT NULL AND user_id = ?",
        gone,
      ),
    ).toBe(0);
    expect(await attachAccount(db, gone, "clerk-late", "hash-late")).toBe(false);
    expect(await restorePassage(db, theirs)).toBe("author_deleted");

    expect(await count("SELECT 1 FROM users WHERE id = ? AND deleted_at = ?", gone, NOW)).toBe(1);
    expect(
      await count(
        "SELECT 1 FROM users WHERE id = ? AND (display_name IS NOT NULL OR clerk_user_id IS NOT NULL OR suspended_at IS NOT NULL OR suggestion_consent_at IS NOT NULL)",
        gone,
      ),
    ).toBe(0);
    for (const table of ["stories WHERE id = 'late0'", "participants WHERE id = 'p-late'"]) {
      expect(await count(`SELECT 1 FROM ${table}`)).toBe(0);
    }
    expect(await count("SELECT 1 FROM passages WHERE id LIKE 'late-%'")).toBe(0);
    expect(await count("SELECT 1 FROM legal_document_acceptances WHERE user_id = ?", gone)).toBe(0);
    expect(await count("SELECT 1 FROM push_subscriptions WHERE user_id = ?", gone)).toBe(0);
    expect(await count("SELECT 1 FROM store_app_push_tokens WHERE user_id = ?", gone)).toBe(0);
    expect((await loadStory(db, storyId))?.state.turnVersion).toBe(version);
  });

  // A merge deletes the row it moves from, so it must not run for either side once erased. Neither
  // row of an erased user has a name, which is what the merge's other guard reads.
  it.each(["from", "into"])("merges nothing when the %s user is erased", async (side) => {
    const erased = await insertUser(db, `merge-erased-${side}`);
    const other = await insertUser(db, `merge-other-${side}`);
    await erase(erased);
    const [from, into] = side === "from" ? [erased, other] : [other, erased];

    const merged = await mergeUserInto(
      db,
      {
        id: from,
        displayName: null,
        displayNameKey: null,
        suspendedAt: null,
        suggestionConsentAt: null,
      },
      into,
    );

    expect(merged).toBeNull();
    expect(await count("SELECT 1 FROM users WHERE id IN (?, ?)", from, into)).toBe(2);
  });

  it("makes no account user for a deleted Clerk user", async () => {
    await recordDeletedClerkUser(db, { clerkUserIdHash: "hash-old", deletedOn: 0 });
    await recordDeletedClerkUser(db, { clerkUserIdHash: "hash-old", deletedOn: 9 });
    const anonymous = await insertUser(db, "attaching");

    expect(
      await createAccountUser(db, {
        id: "late-account",
        clerkUserId: "clerk-old",
        clerkUserIdHash: "hash-old",
        createdAt: NOW,
      }),
    ).toBeNull();
    expect(await attachAccount(db, anonymous, "clerk-old", "hash-old")).toBe(false);
    expect(await count("SELECT 1 FROM users WHERE clerk_user_id = 'clerk-old'")).toBe(0);
    expect(await count("SELECT 1 FROM deleted_clerk_users WHERE deleted_on = 0")).toBeGreaterThan(
      0,
    );
  });

  it("names a deleted user as such, and keeps every read of their story working", async () => {
    const { gone, kept, storyId } = await seed("nam");
    await erase(gone);

    const story = await loadStoryWithPassages(db, storyId);

    expect(story?.loaded.participants.map((p) => p.displayName)).toEqual([
      "Kept nam",
      "Deleted user",
    ]);
    expect(story?.passages.map((p) => [p.authorName, p.authorDeleted, p.removed])).toEqual([
      ["Kept nam", undefined, undefined],
      ["Deleted user", true, true],
    ]);
    // No deleted user is a writer. The list must cope all the same.
    await db.prepare("UPDATE participants SET left_at = NULL WHERE user_id = ?").bind(gone).run();
    expect((await loadMyStories(db, kept)).writers.map((w) => w.displayName)).toEqual([
      "Kept nam",
      "Deleted user",
    ]);
  });
});
