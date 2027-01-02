import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { canSkipTurn } from "../../client/logic/storyRules";
import { currentVersion } from "../../shared/legalDocuments";
import {
  createLegalDocumentAcceptanceResponseSchema,
  meResponseSchema,
  myStoriesResponseSchema,
  renameResponseSchema,
} from "../../shared/api";
import { loadStoreAppPushTokens } from "../db/storeAppPushTokenRepo";
import { loadPushSubscriptions } from "../db/pushRepo";
import { saveLastReadPassage } from "../db/storyRepo";
import {
  findUserByClerkUserId,
  findUserById,
  mergeUserInto,
  createAccountUser,
} from "../db/userRepo";
import {
  createBrowser,
  createStory,
  createTestApp,
  joinStory,
  readError,
  readStory,
  T0,
  type Browser,
  type Clock,
  nameInTest,
  giveSuggestionConsent,
  REFUSED_WORD,
} from "../testing/browser";
import { beforeWrite } from "../testing/gatedDb";
import { putStoreAppPushToken } from "../testing/storeAppPushTokens";
import { deletePushSubscription, putPushSubscription } from "../testing/pushSubscriptions";
import { createFakePushSender, type FakePushSender } from "../testing/fakePushSender";
import { signSessionToken, type SessionTokenOptions } from "../testing/sessionToken";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { userIdOf } from "../testing/users";

const ORIGIN = "http://localhost";
const PATH = "/api/users/me/account";
const ACCEPTANCES_PATH = "/api/users/me/legal-document-acceptances";
const CURRENT_TERMS_OF_SERVICE = {
  legalDocumentId: "terms-of-service",
  version: currentVersion("terms-of-service").version,
};
const P256DH = "B".repeat(87);
const AUTH = "a".repeat(22);

const rowSchema = z.object({
  userId: z.string(),
  leftAt: z.number().nullable(),
  position: z.number(),
});

async function suspendStored(db: D1Database, userId: string) {
  await db.prepare("UPDATE users SET suspended_at = 1 WHERE id = ?").bind(userId).run();
}

async function standingOf(db: D1Database, userId: string) {
  const user = await db
    .prepare("SELECT suspended_at IS NOT NULL AS suspended FROM users WHERE id = ?")
    .bind(userId)
    .all();
  const rows = await db
    .prepare("SELECT id FROM participants WHERE user_id = ? AND left_at IS NULL")
    .bind(userId)
    .all();

  return { users: user.results, activeStories: rows.results.length };
}

describe("PUT /api/users/me/account", () => {
  let testEnv: TestEnv;
  let env: Env;
  let sender: FakePushSender;
  let storyCount = 0;
  const clock: Clock = { now: T0 };
  let app: ReturnType<typeof createTestApp>;

  beforeAll(async () => {
    testEnv = await createTestEnv();
    env = withQuietRoom(testEnv.env);
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  // A fresh sender per test; story IDs stay unique across the file.
  function setUp(): void {
    sender = createFakePushSender();
    app = createTestApp(
      clock,
      () => {
        storyCount += 1;
        return `u${String(storyCount).padStart(4, "0")}`;
      },
      undefined,
      undefined,
      sender,
    );
  }

  // A browser that holds a cookie and no session.
  const anonymous = () => createBrowser(app, env, ORIGIN);

  async function account(clerkUserId: string, options?: SessionTokenOptions): Promise<Browser> {
    const browser = createBrowser(app, env, ORIGIN);
    browser.sessionToken = await signSessionToken(clerkUserId, ORIGIN, options);

    return browser;
  }

  async function participantRows(storyId: string) {
    const result = await testEnv.env.DB.prepare(
      `SELECT user_id AS userId, left_at AS leftAt, position FROM participants
       WHERE story_id = ? ORDER BY position`,
    )
      .bind(storyId)
      .all();

    return z.array(rowSchema).parse(result.results);
  }

  async function acceptanceRows() {
    const result = await testEnv.env.DB.prepare(
      `SELECT id, user_id AS userId, legal_document_id AS legalDocumentId, version,
         story_id AS storyId, accepted_at AS acceptedAt
       FROM legal_document_acceptances ORDER BY id`,
    ).all();

    return z
      .array(
        z.object({
          id: z.string(),
          userId: z.string(),
          legalDocumentId: z.string(),
          version: z.number(),
          storyId: z.string().nullable(),
          acceptedAt: z.number(),
        }),
      )
      .parse(result.results);
  }

  async function pushEndpoints(): Promise<string[]> {
    const result = await testEnv.env.DB.prepare("SELECT endpoint FROM push_subscriptions").all();

    return z
      .array(z.object({ endpoint: z.string() }))
      .parse(result.results)
      .map((row) => row.endpoint);
  }

  async function count(table: "users" | "participants" | "push_subscriptions"): Promise<number> {
    const row = await testEnv.env.DB.prepare(`SELECT COUNT(*) AS count FROM ${table}`).first();

    return z.object({ count: z.number() }).parse(row).count;
  }

  // Ben started the story, and the account and then an anonymous phone joined it. `save` stores the
  // phone's place at the opening, as a request from the phone would.
  async function sharedStory(clerkUserId: string) {
    const laptop = await account(clerkUserId);
    const ben = anonymous();
    const storyId = await createStory(ben, nameInTest("Ben"));
    await joinStory(laptop, storyId, nameInTest("Ana"));
    const phone = anonymous();
    const participantId = await joinStory(phone, storyId, nameInTest("Ana on phone"));
    const [opening = ""] = await passageIds(laptop, storyId);
    phone.sessionToken = await signSessionToken(clerkUserId, ORIGIN);
    const save = async () => {
      await saveLastReadPassage(testEnv.env.DB, storyId, participantId, opening);
    };

    return { laptop, ben, phone, storyId, opening, save };
  }

  describe("GET /api/users/me", () => {
    it("reports no name and creates no user or cookie for a browser with none, then the name once it has one", async () => {
      setUp();
      const phone = anonymous();
      const signedIn = await account("user_me_unknown");
      const users = await count("users");

      const before = await phone.get("/api/users/me");
      const signedInBefore = await signedIn.get("/api/users/me");

      expect(meResponseSchema.parse(await before.json())).toEqual({
        displayName: null,
        missingLegalDocumentAcceptances: [CURRENT_TERMS_OF_SERVICE],
        holdsData: false,
        suggestionConsent: false,
      });
      expect(meResponseSchema.parse(await signedInBefore.json())).toEqual({
        displayName: null,
        missingLegalDocumentAcceptances: [CURRENT_TERMS_OF_SERVICE],
        holdsData: true,
        suggestionConsent: false,
      });
      expect([before.headers.getSetCookie(), signedInBefore.headers.getSetCookie()]).toEqual([
        [],
        [],
      ]);
      expect(await count("users")).toBe(users);
      expect(await findUserByClerkUserId(testEnv.env.DB, "user_me_unknown")).toBeNull();

      await createStory(phone, nameInTest("Ana on phone"));
      const after = await phone.get("/api/users/me");

      expect(meResponseSchema.parse(await after.json())).toEqual({
        displayName: nameInTest("Ana on phone"),
        missingLegalDocumentAcceptances: [],
        holdsData: true,
        suggestionConsent: false,
      });
    });
  });

  describe("PATCH /api/users/me", () => {
    it("renames the user for next time only, or in every story where the name is free", async () => {
      setUp();
      const ana = anonymous();
      const own = await createStory(ana, nameInTest("Ana"), "Ana's opening.");
      const ben = anonymous();
      const shared = await createStory(ben, nameInTest("Ben"), "Ben's opening.");
      await joinStory(ana, shared);
      const nameIn = async (storyId: string) =>
        (await readStory(ana, storyId)).participants.find(({ userId }) => userId === anaId)
          ?.displayName;
      const anaId = await userIdOf(testEnv.env.DB, ana);

      const future = await rename(ana, nameInTest("Ben"), "future_stories");

      expect(future.status).toBe(200);
      expect(await future.json()).toEqual({ renamedStoryCount: 0, storiesWithNameTaken: [] });
      expect([await nameIn(own), await nameIn(shared)]).toEqual([
        nameInTest("Ana"),
        nameInTest("Ana"),
      ]);

      const refreshed: string[] = [];
      const noting = withRoom(testEnv.env, (storyId) => ({
        refresh: () => {
          refreshed.push(storyId);

          return Promise.resolve();
        },
      }));
      const everywhere = await rename(ana, nameInTest("Ben"), "all_stories", noting);
      await Promise.all(ana.backgroundWork);

      expect(everywhere.status).toBe(200);
      expect(renameResponseSchema.parse(await everywhere.json())).toEqual({
        renamedStoryCount: 1,
        storiesWithNameTaken: [
          {
            storyId: shared,
            displayName: nameInTest("Ana"),
            opening: "Ben's opening.",
            openingAuthorId: await userIdOf(testEnv.env.DB, ben),
            openingIsMine: false,
          },
        ],
      });
      expect(refreshed).toEqual([own]);
      expect([await nameIn(own), await nameIn(shared)]).toEqual([
        nameInTest("Ben"),
        nameInTest("Ana"),
      ]);
      const me = meResponseSchema.parse(await (await ana.get("/api/users/me")).json());
      expect(me.displayName).toBe(nameInTest("Ben"));
    });

    it("quotes nothing of a removed opening in the list of stories", async () => {
      setUp();
      const ben = anonymous();
      const shared = await createStory(ben, nameInTest("Ben"), "Removed words.");
      const ana = anonymous();
      await joinStory(ana, shared, nameInTest("Ana"));
      await testEnv.env.DB.prepare("UPDATE passages SET removed_at = 1 WHERE story_id = ?")
        .bind(shared)
        .run();

      const response = await rename(ana, nameInTest("Ben"), "all_stories");

      expect(renameResponseSchema.parse(await response.json()).storiesWithNameTaken).toEqual([
        expect.objectContaining({ storyId: shared, opening: "", openingRemoved: true }),
      ]);
    });

    it("refuses a bad name, a filtered name, a user it doesn't know and one it suspended", async () => {
      setUp();
      const ana = anonymous();
      await createStory(ana, nameInTest("Ana"));

      expect(await answer(await rename(ana, " ", "all_stories"))).toEqual([
        400,
        { error: "invalid_display_name" },
      ]);
      expect(await answer(await rename(ana, REFUSED_WORD, "all_stories"))).toEqual([
        400,
        { error: "text_not_allowed", field: "displayName" },
      ]);
      expect((await rename(ana, "Ann", "this_story")).status).toBe(400);
      expect(await answer(await rename(anonymous(), "Ann", "all_stories"))).toEqual([
        404,
        { error: "not_found" },
      ]);

      // Suspended and then gone after the route has read them, so only the write can refuse.
      const anaId = await userIdOf(testEnv.env.DB, ana);
      const late = (sql: string): Env =>
        Object.assign(withQuietRoom(testEnv.env), {
          DB: beforeWrite(testEnv.env.DB, () => testEnv.env.DB.prepare(sql).bind(anaId).run(), {
            loads: 0,
          }),
        });
      const suspended = late("UPDATE users SET suspended_at = 1 WHERE id = ?");
      expect(await answer(await rename(ana, "Ann", "all_stories", suspended))).toEqual([
        403,
        { error: "user_suspended" },
      ]);
      expect((await rename(ana, "Ann", "all_stories")).status).toBe(403);
      await testEnv.env.DB.prepare("UPDATE users SET suspended_at = NULL WHERE id = ?")
        .bind(anaId)
        .run();
      const gone = late("UPDATE users SET deleted_at = 1 WHERE id = ?");
      expect((await rename(ana, "Ann", "all_stories", gone)).status).toBe(404);
    });
  });

  describe("POST /api/users/me/legal-document-acceptances", () => {
    it("records the legal document acceptance for a new browser and stops listing it as missing", async () => {
      setUp();
      const phone = anonymous();

      const response = await phone.post(ACCEPTANCES_PATH, CURRENT_TERMS_OF_SERVICE);

      expect(response.status).toBe(201);
      const { legalDocumentAcceptanceId } = createLegalDocumentAcceptanceResponseSchema.parse(
        await response.json(),
      );
      expect(response.headers.get("Location")).toBe(
        `${ACCEPTANCES_PATH}/${legalDocumentAcceptanceId}`,
      );
      expect(response.headers.getSetCookie()).toHaveLength(1);
      const phoneUserId = await userIdOf(testEnv.env.DB, phone);
      expect((await acceptanceRows()).filter(({ userId }) => userId === phoneUserId)).toEqual([
        {
          id: legalDocumentAcceptanceId,
          userId: phoneUserId,
          ...CURRENT_TERMS_OF_SERVICE,
          storyId: null,
          acceptedAt: clock.now,
        },
      ]);
      const me = meResponseSchema.parse(await (await phone.get("/api/users/me")).json());
      expect(me.missingLegalDocumentAcceptances).toEqual([]);
    });

    it("records it for the account user of a signed-in request", async () => {
      setUp();
      const laptop = await account("user_accepts_terms");

      const response = await laptop.post(ACCEPTANCES_PATH, CURRENT_TERMS_OF_SERVICE);

      expect(response.status).toBe(201);
      const accountUser = await findUserByClerkUserId(testEnv.env.DB, "user_accepts_terms");
      expect((await acceptanceRows()).map(({ userId }) => userId)).toContain(accountUser?.id);
    });

    it("refuses a version that is not the current one, or a field it does not know, and creates no user", async () => {
      setUp();
      const phone = anonymous();
      const users = await count("users");
      const acceptances = (await acceptanceRows()).length;

      const stale = await phone.post(ACCEPTANCES_PATH, {
        ...CURRENT_TERMS_OF_SERVICE,
        version: CURRENT_TERMS_OF_SERVICE.version + 1,
      });
      const extra = await phone.post(ACCEPTANCES_PATH, {
        ...CURRENT_TERMS_OF_SERVICE,
        storyId: "abc12",
      });

      expect([await readError(stale), await readError(extra)]).toEqual([
        "bad_request",
        "bad_request",
      ]);
      expect([stale.status, extra.status]).toEqual([400, 400]);
      expect(await count("users")).toBe(users);
      expect(await acceptanceRows()).toHaveLength(acceptances);
    });
  });

  describe("a first sign-in", () => {
    it("gives the device user the account, keeps its stories and answers 204", async () => {
      setUp();
      const phone = anonymous();
      const storyId = await createStory(phone);
      const deviceUserId = await userIdOf(testEnv.env.DB, phone);

      const response = await signIn(phone, "user_first");

      expect(response.status).toBe(204);
      expect(await response.text()).toBe("");
      expect((await findUserByClerkUserId(testEnv.env.DB, "user_first"))?.id).toBe(deviceUserId);
      expect(await storyIds(phone)).toEqual([storyId]);
      const hash = await testEnv.env.DB.prepare(
        "SELECT browser_token_hash AS hash FROM users WHERE id = ?",
      )
        .bind(deviceUserId)
        .first();
      expect(z.object({ hash: z.null() }).parse(hash)).toEqual({ hash: null });
    });

    it("does nothing for a browser with no user", async () => {
      setUp();
      const before = await count("users");

      const response = await signIn(anonymous(), "user_nobody");

      expect(response.status).toBe(204);
      expect(await count("users")).toBe(before);
    });

    it("leaves the cookie naming no user, so signing out forgets the stories", async () => {
      setUp();
      const phone = anonymous();
      await createStory(phone);
      await signIn(phone, "user_signs_out");

      phone.sessionToken = null;

      expect(await storyIds(phone)).toEqual([]);
    });

    it("changes nothing for a user that already holds the account and still has its cookie", async () => {
      setUp();
      const phone = anonymous();
      const storyId = await createStory(phone);
      const userId = await userIdOf(testEnv.env.DB, phone);
      await testEnv.env.DB.prepare("UPDATE users SET clerk_user_id = ? WHERE id = ?")
        .bind("user_both", userId)
        .run();

      const response = await signIn(phone, "user_both");

      expect(response.status).toBe(204);
      expect(await userIdOf(testEnv.env.DB, phone)).toBe(userId);
      expect(await storyIds(phone)).toEqual([storyId]);
    });

    it("lets the next sign-in find the stories again", async () => {
      setUp();
      const phone = anonymous();
      const storyId = await createStory(phone);
      await signIn(phone, "user_back");

      phone.sessionToken = await signSessionToken("user_back", ORIGIN);

      expect(await storyIds(phone)).toEqual([storyId]);
    });
  });

  describe("a second device", () => {
    it("moves the device's stories, push subscriptions and store app push tokens to the account user", async () => {
      setUp();
      const laptop = await account("user_merge");
      const laptopStory = await createStory(laptop, nameInTest("Ana"));
      const phone = anonymous();
      const phoneStory = await createStory(phone, nameInTest("Ana on phone"));
      const endpoint = await subscribe(phone, "phone-merge");
      const appToken = "ExponentPushToken[phone-merge]";
      expect((await putStoreAppPushToken(phone, { token: appToken })).status).toBe(204);
      const deviceUserId = await userIdOf(testEnv.env.DB, phone);

      const response = await signIn(phone, "user_merge");

      expect(response.status).toBe(204);
      expect(await storyIds(phone)).toEqual([laptopStory, phoneStory].toSorted());
      expect(await storyIds(laptop)).toEqual([laptopStory, phoneStory].toSorted());
      const accountUser = await findUserByClerkUserId(testEnv.env.DB, "user_merge");
      expect(await loadPushSubscriptions(testEnv.env.DB, accountUser?.id ?? "")).toEqual([
        { endpoint, p256dh: P256DH, auth: AUTH },
      ]);
      expect(await loadStoreAppPushTokens(testEnv.env.DB, accountUser?.id ?? "")).toEqual([
        { token: appToken },
      ]);
      const stillThere = await testEnv.env.DB.prepare("SELECT id FROM users WHERE id = ?")
        .bind(deviceUserId)
        .first();
      expect(stillThere).toBeNull();
      // The passages move with the user, and the story keeps the name they used in it.
      const phoneView = await readStory(laptop, phoneStory);
      expect(phoneView.passages.map(({ authorId, authorName }) => [authorId, authorName])).toEqual([
        [accountUser?.id, nameInTest("Ana on phone")],
      ]);
      expect(phoneView.participants.map(({ userId }) => userId)).toEqual([accountUser?.id]);
      const me = meResponseSchema.parse(await (await phone.get("/api/users/me")).json());
      expect(me.displayName).toBe(nameInTest("Ana"));
    });

    it("carries the device user's legal document acceptances to the account user, so the account is not asked again", async () => {
      setUp();
      const laptop = await account("user_merge_terms");
      // The account has a user who has accepted nothing.
      await createAccountUser(testEnv.env.DB, {
        id: "merge-terms-account",
        clerkUserId: "user_merge_terms",
        clerkUserIdHash: "hash-of-user_merge_terms",
        createdAt: T0,
      });
      const phone = anonymous();
      await phone.post(ACCEPTANCES_PATH, CURRENT_TERMS_OF_SERVICE);
      const deviceUserId = await userIdOf(testEnv.env.DB, phone);

      const response = await signIn(phone, "user_merge_terms");

      expect(response.status).toBe(204);
      const accountUser = await findUserByClerkUserId(testEnv.env.DB, "user_merge_terms");
      const rows = await acceptanceRows();
      expect(rows.filter(({ userId }) => userId === accountUser?.id)).toHaveLength(1);
      expect(rows.some(({ userId }) => userId === deviceUserId)).toBe(false);
      const me = meResponseSchema.parse(await (await laptop.get("/api/users/me")).json());
      expect(me.missingLegalDocumentAcceptances).toEqual([]);
    });

    it("merges when another request claims the account while this one attaches it", async () => {
      setUp();
      const phone = anonymous();
      const phoneStory = await createStory(phone, nameInTest("Ana on phone"));
      const deviceUserId = await userIdOf(testEnv.env.DB, phone);
      phone.sessionToken = await signSessionToken("user_raced", ORIGIN);

      const response = await phone.put(
        PATH,
        {},
        { env: claimedJustBeforeAttach(env, "user_raced") },
      );

      expect(response.status).toBe(204);
      const accountUser = await findUserByClerkUserId(testEnv.env.DB, "user_raced");
      expect(accountUser?.id).not.toBe(deviceUserId);
      expect((await participantRows(phoneStory)).map((row) => row.userId)).toEqual([
        accountUser?.id,
      ]);
    });

    // Pins that a yes follows the account: given on one device, a device that signs in later asks
    // for suggestions without being asked again.
    it("lets a second device ask for suggestions after a yes given on the first", async () => {
      setUp();
      const phone = anonymous();
      const storyId = await createStory(phone, nameInTest("Una"), "Opening.");
      await giveSuggestionConsent(phone);
      phone.sessionToken = await signSessionToken("user_consented", ORIGIN);
      expect((await phone.put(PATH, {})).status).toBe(204);
      const laptop = await account("user_consented");
      const ben = anonymous();
      await joinStory(ben, storyId, nameInTest("Ben"));
      const { turn } = await readStory(ben, storyId);
      await ben.post(`/api/stories/${storyId}/passages`, {
        text: "Ben's.",
        turnVersion: turn.version,
        startsParagraph: false,
      });

      const response = await laptop.post(`/api/stories/${storyId}/suggestions`, {});

      expect(response.status).toBe(200);
    });

    it("is safe to repeat", async () => {
      setUp();
      const laptop = await account("user_repeat");
      await createStory(laptop);
      const phone = anonymous();
      await createStory(phone, nameInTest("Ana on phone"));
      await signIn(phone, "user_repeat");
      const before = [await count("users"), await count("participants")];

      const again = await phone.put(PATH, {});
      const laptopAgain = await laptop.put(PATH, {});

      expect([again.status, laptopAgain.status]).toEqual([204, 204]);
      expect([await count("users"), await count("participants")]).toEqual(before);
      expect(await storyIds(phone)).toHaveLength(2);
    });

    it("takes the device out of a story both are in: the turn passes and the row is the account's", async () => {
      setUp();
      const laptop = await account("user_shared");
      const storyId = await createStory(laptop, nameInTest("Ana"));
      const phone = anonymous();
      await joinStory(phone, storyId, nameInTest("Ana on phone"));
      const ben = anonymous();
      await joinStory(ben, storyId, nameInTest("Ben"));
      await subscribe(ben, "ben-shared");
      await settle(laptop, phone, ben);
      const accountUser = await findUserByClerkUserId(testEnv.env.DB, "user_shared");
      expect(accountUser).not.toBeNull();
      // Ana wrote the opening, so the phone holds the turn.
      const before = await readStory(phone, storyId);
      expect(before.turn.holderId).toBe(before.me);
      sender.sent.length = 0;

      const response = await signIn(phone, "user_shared");
      await settle(phone);

      expect(response.status).toBe(204);
      const rows = await participantRows(storyId);
      expect(rows.map((row) => row.userId)).toEqual([
        accountUser?.id,
        accountUser?.id,
        expect.any(String),
      ]);
      expect(rows.map((row) => row.leftAt !== null)).toEqual([false, true, false]);
      const asBen = await readStory(ben, storyId);
      expect(asBen.turn.holderId).toBe(asBen.me);
      expect(sender.sent.map(({ subscription }) => subscription.endpoint)).toEqual([
        "https://fcm.googleapis.com/send/ben-shared",
      ]);
      expect(await storyIds(laptop)).toEqual([storyId]);
    });

    it("keeps whichever last read passage is further on in each story", async () => {
      setUp();
      const laptop = await account("user_places");
      const [laptopAhead, phoneAhead] = [
        await createStory(laptop, nameInTest("Ana")),
        await createStory(laptop, nameInTest("Ana")),
      ];
      const phone = anonymous();
      await joinStory(phone, laptopAhead, nameInTest("Ana on phone"));
      await joinStory(phone, phoneAhead, nameInTest("Ana on phone"));
      const phoneOnly = await createStory(phone, nameInTest("Ana on phone"));
      await writeAs(phone, laptopAhead, 1);
      await writeAs(phone, phoneAhead, 1);
      const [opening, reply] = await passageIds(laptop, laptopAhead);
      const [otherOpening, otherReply] = await passageIds(laptop, phoneAhead);
      const [alone] = await passageIds(phone, phoneOnly);
      await saveLastRead(laptop, laptopAhead, reply);
      await saveLastRead(phone, laptopAhead, opening);
      await saveLastRead(laptop, phoneAhead, otherOpening);
      await saveLastRead(phone, phoneAhead, otherReply);
      await saveLastRead(phone, phoneOnly, alone);
      await settle(laptop, phone);

      expect((await signIn(phone, "user_places")).status).toBe(204);
      await settle(phone);

      const places = [laptopAhead, phoneAhead, phoneOnly].map(
        async (storyId) => (await readStory(laptop, storyId)).lastReadPassageId,
      );
      expect(await Promise.all(places)).toEqual([reply, otherReply, alone]);
    });

    // The save lands after the merge has loaded the story and just before the leave is written, with
    // nothing else changed. Only a carry inside the leave's own batch reads it.
    it("keeps a place the device saves just before it leaves a shared story", async () => {
      setUp();
      const { laptop, ben, phone, storyId, opening, save } = await sharedStory("user_saved_late");

      const response = await phone.put(PATH, {}, { env: beforeFirstLeave(env, save) });

      expect(response.status).toBe(204);
      expect((await readStory(laptop, storyId)).lastReadPassageId).toBe(opening);
      expect((await readStory(ben, storyId)).lastReadPassageId).toBeNull();
    });

    // Another write moves the turn as the device saves, so the first leave is refused and the retry
    // has to carry the place.
    it("keeps a place the device saves when its first leave is refused", async () => {
      setUp();
      const { laptop, phone, storyId, opening, save } = await sharedStory("user_saved_clash");
      const saveAndMoveTurn = async () => {
        await save();
        await testEnv.env.DB.prepare(
          "UPDATE stories SET turn_version = turn_version + 1 WHERE id = ?",
        )
          .bind(storyId)
          .run();
      };

      const response = await phone.put(PATH, {}, { env: beforeFirstLeave(env, saveAndMoveTurn) });

      expect(response.status).toBe(204);
      expect((await readStory(laptop, storyId)).lastReadPassageId).toBe(opening);
    });

    // The first device's merge leaves a left row for the account, ahead of its active one in the
    // turn order. The second device's place must go to the active one.
    it("hands the place to the account's active participant, not one that has left", async () => {
      setUp();
      const laptop = await account("user_left_row");
      const storyId = await createStory(anonymous(), nameInTest("Ben"));
      const firstPhone = anonymous();
      await joinStory(firstPhone, storyId, nameInTest("Ana on first phone"));
      await joinStory(laptop, storyId, nameInTest("Ana"));
      expect((await signIn(firstPhone, "user_left_row")).status).toBe(204);
      const secondPhone = anonymous();
      await joinStory(secondPhone, storyId, nameInTest("Ana on second phone"));
      const [opening] = await passageIds(secondPhone, storyId);
      await saveLastRead(secondPhone, storyId, opening);

      expect((await signIn(secondPhone, "user_left_row")).status).toBe(204);

      expect((await readStory(laptop, storyId)).lastReadPassageId).toBe(opening);
    });

    it("keeps the device's place in a story the account has left", async () => {
      setUp();
      const laptop = await account("user_left_before");
      const storyId = await createStory(laptop, nameInTest("Ana"));
      expect((await laptop.post(`/api/stories/${storyId}/leave`, {})).status).toBe(204);
      const phone = anonymous();
      await joinStory(phone, storyId, nameInTest("Ana on phone"));
      const [opening] = await passageIds(phone, storyId);
      await saveLastRead(phone, storyId, opening);

      expect((await signIn(phone, "user_left_before")).status).toBe(204);

      expect((await readStory(laptop, storyId)).lastReadPassageId).toBe(opening);
    });

    // The device wrote last, then left the story in the merge, so its passage is now the account
    // user's. Without moving the last contributor to the account user's active row, a skip of Ben
    // would hand the turn to the account user right after they wrote, while the client (which finds
    // the last writer by user) offers no skip.
    it("keeps the device's passage as the last write after a merge into a writer in the story", async () => {
      setUp();
      clock.now = T0;
      const laptop = await account("user_last_writer");
      const storyId = await createStory(laptop, nameInTest("Ana"));
      const ben = anonymous();
      await joinStory(ben, storyId, nameInTest("Ben"));
      const phone = anonymous();
      await joinStory(phone, storyId, nameInTest("Ana on phone"));
      await writeAs(ben, storyId, 2);
      await writeAs(phone, storyId, 3);
      // The turn passed to the laptop; the phone skips it on to Ben.
      expect((await phone.post(`/api/stories/${storyId}/skip`, { turnVersion: 4 })).status).toBe(
        204,
      );
      await settle(laptop, phone, ben);

      expect((await signIn(phone, "user_last_writer")).status).toBe(204);
      await settle(phone);

      const asAccount = await readStory(laptop, storyId);
      expect(asAccount.turn.holderId).not.toBe(asAccount.me);
      expect(canSkipTurn(asAccount)).toBe(false);
      const skipped = await laptop.post(`/api/stories/${storyId}/skip`, {
        turnVersion: asAccount.turn.version,
      });
      expect(skipped.status).toBe(409);
      expect(await readError(skipped)).toBe("no_one_to_skip_to");
    });

    it("finishes when the device left the story while the merge was running", async () => {
      setUp();
      const laptop = await account("user_left_meanwhile");
      const storyId = await createStory(laptop, nameInTest("Ana"));
      const phone = anonymous();
      await joinStory(phone, storyId, nameInTest("Ana on phone"));
      await joinStory(anonymous(), storyId, nameInTest("Ben"));
      const deviceUserId = await userIdOf(testEnv.env.DB, phone);
      phone.sessionToken = await signSessionToken("user_left_meanwhile", ORIGIN);

      const response = await phone.put(
        PATH,
        {},
        { env: deviceLeavesAfterFirstLoad(env, storyId, deviceUserId) },
      );

      expect(response.status).toBe(204);
      expect((await participantRows(storyId)).map((row) => row.leftAt !== null)).toEqual([
        false,
        true,
        false,
      ]);
    });

    it("answers 409 stale_turn when other writes keep moving the story, and a retry finishes", async () => {
      setUp();
      const laptop = await account("user_stale");
      const storyId = await createStory(laptop, nameInTest("Ana"));
      const phone = anonymous();
      await joinStory(phone, storyId, nameInTest("Ana on phone"));
      await joinStory(anonymous(), storyId, nameInTest("Ben"));
      const outpaced = outpacedLeaves(env, storyId);
      phone.sessionToken = await signSessionToken("user_stale", ORIGIN);

      const refused = await phone.put(PATH, {}, { env: outpaced });

      expect(refused.status).toBe(409);
      expect(await readError(refused)).toBe("stale_turn");
      expect((await participantRows(storyId)).map((row) => row.leftAt !== null)).toEqual([
        false,
        false,
        false,
      ]);
      const retried = await phone.put(PATH, {});
      expect(retried.status).toBe(204);
      expect((await participantRows(storyId)).map((row) => row.leftAt !== null)).toEqual([
        false,
        true,
        false,
      ]);
    });
  });

  // An account with a story of its own, and a phone with one of its own and one it shares.
  async function twoUsers(name: string) {
    setUp();
    const laptop = await account(`user_${name}`);
    await createStory(laptop, nameInTest("Ana"));
    const phone = anonymous();
    await createStory(phone, nameInTest("Ana on phone"));
    const shared = await createStory(anonymous(), nameInTest("Ben"));
    await joinStory(laptop, shared);
    await joinStory(phone, shared);
    const accountId = (await findUserByClerkUserId(testEnv.env.DB, `user_${name}`))?.id ?? "";
    const deviceId = await userIdOf(testEnv.env.DB, phone);
    phone.sessionToken = await signSessionToken(`user_${name}`, ORIGIN);

    return { phone, shared, accountId, deviceId };
  }

  describe("a suspended user", () => {
    const OUT = { users: [{ suspended: 1 }], activeStories: 0 };
    const GONE = { users: [], activeStories: 0 };

    it.each(["device", "account"] as const)(
      "merges into a suspended account that is in no story when the %s user was suspended",
      async (which) => {
        const { phone, accountId, deviceId } = await twoUsers(`suspended_${which}`);
        await suspendStored(testEnv.env.DB, which === "device" ? deviceId : accountId);

        const response = await phone.put(PATH, {});

        expect(response.status).toBe(204);
        expect(await standingOf(testEnv.env.DB, accountId)).toEqual(OUT);
        expect(await standingOf(testEnv.env.DB, deviceId)).toEqual(GONE);
      },
    );

    it("finishes on the next call when taking them out was cut short", async () => {
      const { phone, shared, accountId, deviceId } = await twoUsers("suspended_cut_short");
      await suspendStored(testEnv.env.DB, deviceId);

      const refused = await phone.put(PATH, {}, { env: outpacedLeaves(env, shared) });

      expect(refused.status).toBe(409);
      expect((await standingOf(testEnv.env.DB, accountId)).users).toEqual([{ suspended: 1 }]);

      expect((await phone.put(PATH, {})).status).toBe(204);
      expect(await standingOf(testEnv.env.DB, accountId)).toEqual(OUT);
      expect(await standingOf(testEnv.env.DB, deviceId)).toEqual(GONE);
    });

    it("is refused the merge when just one of the two was suspended after the read", async () => {
      const { accountId, deviceId } = await twoUsers("suspended_late");
      const device = await findUserById(testEnv.env.DB, deviceId);
      await suspendStored(testEnv.env.DB, accountId);

      expect(device).not.toBeNull();
      expect(device && (await mergeUserInto(testEnv.env.DB, device, accountId))).toBe(false);
      expect((await standingOf(testEnv.env.DB, deviceId)).users).toHaveLength(1);
    });
  });

  describe("the user's devices", () => {
    it("lists the stories of both and pushes the turn to both", async () => {
      setUp();
      const laptop = await account("user_devices");
      const storyId = await createStory(laptop, nameInTest("Ana"));
      const laptopEndpoint = await subscribe(laptop, "laptop-devices");
      const ben = anonymous();
      await joinStory(ben, storyId, nameInTest("Ben"));
      const phone = anonymous();
      const phoneStory = await createStory(phone, nameInTest("Ana on phone"));
      const phoneEndpoint = await subscribe(phone, "phone-devices");
      await signIn(phone, "user_devices");
      await settle(laptop, phone, ben);
      sender.sent.length = 0;
      const view = await readStory(ben, storyId);

      const written = await ben.post(`/api/stories/${storyId}/passages`, {
        text: "And then.",
        turnVersion: view.turn.version,
        startsParagraph: false,
      });
      await settle(ben);

      expect(written.status).toBe(201);
      expect(await storyIds(laptop)).toEqual([storyId, phoneStory].toSorted());
      expect(await storyIds(phone)).toEqual([storyId, phoneStory].toSorted());
      expect(sender.sent.map(({ subscription }) => subscription.endpoint).toSorted()).toEqual(
        [laptopEndpoint, phoneEndpoint].toSorted(),
      );
    });
  });

  describe("signing out", () => {
    it("removes the device's push subscription while the session is valid", async () => {
      setUp();
      const phone = anonymous();
      await createStory(phone);
      await signIn(phone, "user_sign_out_push");
      const endpoint = await subscribe(phone, "phone-sign-out");

      const removed = await deletePushSubscription(phone, endpoint);

      expect(removed.status).toBe(204);
      expect(await pushEndpoints()).not.toContain(endpoint);
    });

    it("drops the row on the next load after a session that ended elsewhere", async () => {
      setUp();
      const phone = anonymous();
      await createStory(phone);
      await signIn(phone, "user_ended_elsewhere");
      const endpoint = await subscribe(phone, "phone-ended");
      expect(await pushEndpoints()).toContain(endpoint);

      phone.sessionToken = null;
      const reload = await putPushSubscription(phone, {
        endpoint,
        keys: { p256dh: P256DH, auth: AUTH },
      });

      expect(reload.status).toBe(204);
      expect(await pushEndpoints()).not.toContain(endpoint);
    });
  });

  describe("a request that is not signed in", () => {
    const cases: [string, () => Promise<Browser>][] = [
      ["expired", () => account("user_x", { expiresInSeconds: -120 })],
      ["missing", () => Promise.resolve(anonymous())],
    ];

    it.each(cases)(
      "is refused with 401 and a challenge when the token is %s",
      async (name, make) => {
        setUp();
        const browser = await make();
        await createStory(createBrowser(app, env, ORIGIN));
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const before = [await count("users"), await count("participants")];

        const response = await browser.put(PATH, {});

        expect(response.status).toBe(401);
        // RFC 6750: no credentials gets a bare challenge, a rejected token gets `error`.
        expect(response.headers.get("WWW-Authenticate")).toBe(
          name === "missing" ? "Bearer" : 'Bearer error="invalid_token"',
        );
        expect(await readError(response)).toBe("invalid_session_token");
        expect([await count("users"), await count("participants")]).toEqual(before);
        warn.mockRestore();
      },
    );

    it("is refused from another origin before the token is read", async () => {
      setUp();
      const browser = await account("user_origin");

      const response = await browser.put(PATH, {}, { origin: "https://evil.example" });

      expect(response.status).toBe(403);
      expect(await readError(response)).toBe("forbidden_origin");
    });

    it("refuses a body with fields", async () => {
      setUp();
      const browser = await account("user_body");

      const response = await browser.put(PATH, { clerkUserId: "user_other" });

      expect(response.status).toBe(400);
      expect(await readError(response)).toBe("bad_request");
    });
  });
});

// Another write moves the story's turn version after every batch, so a leave never finds the
// version it loaded.
function outpacedLeaves(base: Env, storyId: string): Env {
  const db = base.DB;
  const outpaced = {
    prepare: (query: string) => db.prepare(query),
    batch: async <T>(statements: D1PreparedStatement[]) => {
      const results = await db.batch<T>(statements);
      await db
        .prepare("UPDATE stories SET turn_version = turn_version + 1 WHERE id = ?")
        .bind(storyId)
        .run();

      return results;
    },
  };

  // oxlint-disable-next-line typescript/no-unsafe-return -- a partial Env is the point
  return Object.assign(Object.create(null), base, { DB: outpaced });
}

// The first time the account is attached, another request has just claimed it.
function claimedJustBeforeAttach(base: Env, clerkUserId: string): Env {
  const db = base.DB;
  const raced = {
    batch: <T>(statements: D1PreparedStatement[]) => db.batch<T>(statements),
    prepare: (query: string) => {
      const statement = db.prepare(query);
      if (!query.includes("SET clerk_user_id")) {
        return statement;
      }

      return {
        bind: (...values: unknown[]) => ({
          run: async () => {
            await db
              .prepare("INSERT INTO users (id, clerk_user_id, created_at) VALUES (?, ?, 0)")
              .bind(`claimed-${clerkUserId}`, clerkUserId)
              .run();

            return statement.bind(...values).run();
          },
        }),
      };
    },
  };

  // oxlint-disable-next-line typescript/no-unsafe-return -- a partial Env is the point
  return Object.assign(Object.create(null), base, { DB: raced });
}

// After the merge first loads the story, the device user's participant leaves by another request,
// and that request also moves the turn version.
function deviceLeavesAfterFirstLoad(base: Env, storyId: string, userId: string): Env {
  const db = base.DB;
  let loads = 0;
  const racing = {
    prepare: (query: string) => db.prepare(query),
    batch: async <T>(statements: D1PreparedStatement[]) => {
      const results = await db.batch<T>(statements);
      loads += 1;
      if (loads === 1) {
        await db
          .prepare("UPDATE participants SET left_at = 1 WHERE story_id = ? AND user_id = ?")
          .bind(storyId, userId)
          .run();
        await db
          .prepare("UPDATE stories SET turn_version = turn_version + 1 WHERE id = ?")
          .bind(storyId)
          .run();
      }

      return results;
    },
  };

  // oxlint-disable-next-line typescript/no-unsafe-return -- a partial Env is the point
  return Object.assign(Object.create(null), base, { DB: racing });
}

// Runs `write` just before the merge's first leave is written. The merge's first batch loads the
// story and its second is the leave.
function beforeFirstLeave(base: Env, write: () => Promise<void>): Env {
  const db = base.DB;
  let batches = 0;
  const racing = {
    prepare: (query: string) => db.prepare(query),
    batch: async <T>(statements: D1PreparedStatement[]) => {
      batches += 1;
      if (batches === 2) {
        await write();
      }

      return db.batch<T>(statements);
    },
  };

  // oxlint-disable-next-line typescript/no-unsafe-return -- a partial Env is the point
  return Object.assign(Object.create(null), base, { DB: racing });
}

// The test bed's STORY_ROOM can't reach the Durable Object, so every write would log a failed
// room notification. This room accepts and ignores them.
function withQuietRoom(base: Env): Env {
  return withRoom(base, () => ({ notify: () => Promise.resolve() }));
}

function withRoom(base: Env, getByName: (storyId: string) => object): Env {
  // oxlint-disable-next-line typescript/no-unsafe-return -- a partial Env is the point
  return Object.assign(Object.create(null), base, { STORY_ROOM: { getByName } });
}

async function signIn(browser: Browser, clerkUserId: string): Promise<Response> {
  browser.sessionToken = await signSessionToken(clerkUserId, ORIGIN);

  return browser.put(PATH, {});
}

async function answer(response: Response): Promise<[number, unknown]> {
  return [response.status, await response.json()];
}

async function rename(
  browser: Browser,
  displayName: string,
  useDisplayNameIn: string,
  env?: Env,
): Promise<Response> {
  return browser.patch(
    "/api/users/me",
    { displayName, useDisplayNameIn },
    env === undefined ? {} : { env },
  );
}

async function passageIds(browser: Browser, storyId: string): Promise<string[]> {
  return (await readStory(browser, storyId)).passages.map(({ id }) => id);
}

async function saveLastRead(browser: Browser, storyId: string, passageId = ""): Promise<void> {
  const response = await browser.put(`/api/stories/${storyId}/last-read-passage`, { passageId });
  expect(response.status).toBe(204);
}

async function writeAs(browser: Browser, storyId: string, turnVersion: number): Promise<void> {
  const response = await browser.post(`/api/stories/${storyId}/passages`, {
    text: "And then.",
    turnVersion,
    startsParagraph: false,
  });
  expect(response.status).toBe(201);
}

async function storyIds(browser: Browser): Promise<string[]> {
  const response = await browser.get("/api/stories");
  expect(response.status).toBe(200);

  return myStoriesResponseSchema
    .parse(await response.json())
    .stories.map((story) => story.id)
    .toSorted();
}

async function subscribe(browser: Browser, name: string): Promise<string> {
  const endpoint = `https://fcm.googleapis.com/send/${name}`;
  const response = await putPushSubscription(browser, {
    endpoint,
    keys: { p256dh: P256DH, auth: AUTH },
  });
  expect(response.status).toBe(204);

  return endpoint;
}

async function settle(...browsers: Browser[]): Promise<void> {
  await Promise.all(browsers.flatMap((browser) => browser.backgroundWork.splice(0)));
}
