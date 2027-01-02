import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createPassageResponseSchema, type CreatePassageRequest } from "../../shared/api";
import {
  release1StoryViewSchema,
  release1TextRefusalSchema,
} from "../../shared/fixtures/level5/release1Schemas";
import { currentVersion } from "../../shared/legalDocuments";
import { MAX_PARTICIPANTS, TURN_WINDOW_MS } from "../../shared/validation";
import { findNewestPassageId, loadStory } from "../db/storyRepo";
import {
  COPYRIGHT_TERMS_VERSION,
  createBrowser,
  createStory,
  createTestApp,
  fakeContentFilter,
  joinStory,
  nameInTest,
  readError,
  readStory,
  REFUSED_WORD,
  T0,
  type Browser,
  type Clock,
} from "../testing/browser";
import { createFakePushSender } from "../testing/fakePushSender";
import { beforeWrite, losingWriteAnswer } from "../testing/gatedDb";
import { putPushSubscription } from "../testing/pushSubscriptions";
import { reserveTurn } from "../testing/reservations";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { userIdOf } from "../testing/users";

const send = (browser: Browser, storyId: string, body: object, env?: object) =>
  browser.post(`/api/stories/${storyId}/passages`, body, env === undefined ? {} : { env });

// Sends, drops the answer, and sends the same again.
async function sentTwice(browser: Browser, storyId: string, body: object) {
  const first = await send(browser, storyId, body);
  const repeat = await send(browser, storyId, body);
  const answer: unknown = await first.json();

  expect([first.status, repeat.status]).toEqual([201, 201]);
  expect(await repeat.json()).toEqual(answer);
  expect(repeat.headers.get("Location")).toBe(first.headers.get("Location"));

  return createPassageResponseSchema.parse(answer);
}

// A send whose answer never comes is sent again, and may carry a first join with it.
describe("a passage sent with a request ID", () => {
  let testEnv: TestEnv;
  const clock: Clock = { now: T0 };
  const pushSender = createFakePushSender();
  // Run by the next passage's text check, which comes after its request ID is looked up and before
  // the story's newest passage is read.
  let duringTextCheck: (() => Promise<unknown>) | undefined;
  const app = createTestApp(clock, undefined, undefined, undefined, pushSender, async (input) => {
    const run = input.type === "passage" ? duringTextCheck : undefined;
    if (run !== undefined) {
      duringTextCheck = undefined;
      await run();
    }

    return fakeContentFilter(input);
  });

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  const newBrowser = () => createBrowser(app, testEnv.env);

  async function newUser(): Promise<Browser> {
    const browser = newBrowser();
    await browser.put("/api/users/me", {});

    return browser;
  }

  // Ana started the story, and it waits.
  async function waitingStory(): Promise<{ ana: Browser; storyId: string }> {
    clock.now = T0;
    const ana = newBrowser();

    return { ana, storyId: await createStory(ana) };
  }

  // Ana started the story and Ben joined: Ben holds the turn at version 1.
  async function twoPersonStory(): Promise<{ ana: Browser; ben: Browser; storyId: string }> {
    const { ana, storyId } = await waitingStory();
    const ben = newBrowser();
    await joinStory(ben, storyId);

    return { ana, ben, storyId };
  }

  async function rows(sql: string, ...values: unknown[]): Promise<unknown[]> {
    const result = await testEnv.env.DB.prepare(sql)
      .bind(...values)
      .all();

    return result.results;
  }

  async function newestPassageId(storyId: string): Promise<string> {
    return (await findNewestPassageId(testEnv.env.DB, storyId)) ?? "";
  }

  async function turnVersion(storyId: string): Promise<number | undefined> {
    return (await loadStory(testEnv.env.DB, storyId))?.story.turnVersion;
  }

  // What the last screen sends for someone who has not joined.
  async function firstSend(
    storyId: string,
    overrides: Partial<CreatePassageRequest> = {},
  ): Promise<CreatePassageRequest> {
    return {
      text: "Then a knock.",
      turnVersion: 0,
      startsParagraph: false,
      requestId: crypto.randomUUID(),
      lastPassageId: await newestPassageId(storyId),
      join: {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
        termsOfServiceVersion: currentVersion("terms-of-service").version,
        displayName: nameInTest("Cat"),
      },
      ...overrides,
    };
  }

  // Everything a send can write for a user.
  async function writtenBy(browser: Browser) {
    const userId = await userIdOf(testEnv.env.DB, browser);
    const count = async (sql: string) => (await rows(sql, userId)).length;

    return {
      participants: await count("SELECT 1 FROM participants WHERE user_id = ? AND left_at IS NULL"),
      passages: await count("SELECT 1 FROM passages WHERE author_id = ?"),
      acceptances: await count("SELECT 1 FROM legal_document_acceptances WHERE user_id = ?"),
      names: await count("SELECT 1 FROM users WHERE id = ? AND display_name IS NOT NULL"),
    };
  }

  const NOTHING = { participants: 0, passages: 0, acceptances: 0, names: 0 };

  describe("sent again after its answer was lost", () => {
    it("adds once for the reserver, who joins with it at one new version", async () => {
      const { ana, storyId } = await waitingStory();
      const cat = newBrowser();
      await reserveTurn(cat, storyId);
      const version = (await turnVersion(storyId)) ?? -1;

      // Their turn version is not looked at: joins raise it while they type.
      const answer = await sentTwice(cat, storyId, await firstSend(storyId, { turnVersion: 99 }));

      const story = await readStory(cat, storyId);
      expect(story.me).toBe(answer.participantId);
      expect(story.passages.at(-1)?.id).toBe(answer.passageId);
      expect(story.turn).toMatchObject({ holderId: story.participants[0]?.id });
      expect(await turnVersion(storyId)).toBe(version + 1);
      expect(story.turn).not.toHaveProperty("reservedTurn");
      expect(await writtenBy(cat)).toEqual({
        participants: 1,
        passages: 1,
        acceptances: 2,
        names: 1,
      });
      expect((await readStory(ana, storyId)).passages).toHaveLength(2);
    });

    // The first letter was typed without signal, so the turn was never reserved.
    it("adds once for a newcomer to a waiting story", async () => {
      const { storyId } = await waitingStory();
      const cat = await newUser();

      await sentTwice(cat, storyId, await firstSend(storyId));

      expect(await writtenBy(cat)).toEqual({
        participants: 1,
        passages: 1,
        acceptances: 2,
        names: 1,
      });
      expect(await turnVersion(storyId)).toBe(1);
    });

    it("adds once for someone coming back, under the name they had", async () => {
      const { ana, ben, storyId } = await twoPersonStory();
      await ben.post(`/api/stories/${storyId}/leave`, {});
      const body = await firstSend(storyId, {
        join: { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION, displayName: nameInTest("Other") },
      });
      const version = (await turnVersion(storyId)) ?? -1;

      await sentTwice(ben, storyId, body);

      const story = await readStory(ana, storyId);
      expect(story.participants.map((p) => p.displayName)).toEqual([
        ana.displayName,
        ben.displayName,
      ]);
      expect(story.passages.at(-1)?.authorName).toBe(ben.displayName);
      expect(story.turn.version).toBe(version + 1);
    });

    it("adds once for the turn holder, and still answers after they left", async () => {
      const { ben, storyId } = await twoPersonStory();
      const body = {
        text: "Hi.",
        turnVersion: 1,
        startsParagraph: false,
        requestId: crypto.randomUUID(),
      };

      const answer = await sentTwice(ben, storyId, body);
      await ben.post(`/api/stories/${storyId}/leave`, {});
      const afterLeaving = await send(ben, storyId, body);

      expect(answer).toEqual({ passageId: answer.passageId });
      expect(await afterLeaving.json()).toEqual(answer);
      expect((await writtenBy(ben)).passages).toBe(1);
    });

    it("says again which stories kept the old name", async () => {
      const taken = nameInTest("Cat");
      const { ana, storyId } = await waitingStory();
      const { storyId: other } = await waitingStory();
      const cat = newBrowser();
      await joinStory(cat, other, nameInTest("Dog"));

      const answer = await sentTwice(
        cat,
        storyId,
        await firstSend(storyId, {
          join: {
            copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
            displayName: taken,
            useDisplayNameIn: "all_stories",
          },
        }),
      );

      expect(answer.storiesWithNameTaken).toEqual([]);
      expect((await readStory(cat, other)).participants[1]?.displayName).toBe(taken);
      expect((await readStory(ana, storyId)).passages).toHaveLength(2);
    });

    // Nothing was renamed by coming back, so no story can have kept an old name.
    it("lists no stories for someone coming back, whatever name they send", async () => {
      const { ben, storyId } = await twoPersonStory();
      const { storyId: other } = await waitingStory();
      await joinStory(ben, other);
      await ben.post(`/api/stories/${storyId}/leave`, {});
      // Their join and this passage are told apart by when each was written.
      clock.now = T0 + 1;

      const answer = await sentTwice(
        ben,
        storyId,
        await firstSend(storyId, {
          join: {
            copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
            displayName: ben.displayName ?? "",
            useDisplayNameIn: "all_stories",
          },
        }),
      );

      expect(answer).not.toHaveProperty("storiesWithNameTaken");
    });

    // The other copy lands between this one's load and its write.
    it("is one passage when two copies arrive at once", async () => {
      let other: Response | undefined;

      const { response, cat } = await sendAfter(async (storyId, browser, body) => {
        other = await send(browser, storyId, body);
      });

      expect([other?.status, response.status]).toEqual([201, 201]);
      expect(await response.json()).toEqual(await other?.json());
      expect((await writtenBy(cat)).passages).toBe(1);
    });

    // Here it lands late enough for this copy to see its own passage as a newer one.
    it("is one passage when the other copy lands before the newest passage is read", async () => {
      const { storyId } = await waitingStory();
      const cat = await newUser();
      const body = await firstSend(storyId);
      const room = watchedRoom();
      let other: Response | undefined;
      duringTextCheck = async () => {
        other = await send(cat, storyId, body);
      };

      const response = await send(cat, storyId, body, room.env);

      expect([other?.status, response.status]).toEqual([201, 201]);
      expect(await response.json()).toEqual(await other?.json());
      expect((await writtenBy(cat)).passages).toBe(1);
      await expectRoomToldOnce(room, cat, storyId);
    });

    // The unique index, not the turn version, is what refuses this one.
    it("refuses an ID that another story has taken since it was looked for", async () => {
      const { storyId } = await waitingStory();
      const { storyId: other } = await waitingStory();
      const cat = await newUser();
      const body = await firstSend(storyId);
      const elsewhere = { ...(await firstSend(other)), requestId: body.requestId };
      const db = beforeWrite(testEnv.env.DB, () => send(cat, other, elsewhere));

      const response = await send(cat, storyId, body, { ...testEnv.env, DB: db });

      expect(await readError(response)).toBe("bad_request");
      expect((await writtenBy(cat)).passages).toBe(1);
    });

    it("refuses an ID that started a story", async () => {
      const ana = await newUser();
      const requestId = crypto.randomUUID();
      const started = await ana.post("/api/stories", {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
        termsOfServiceVersion: currentVersion("terms-of-service").version,
        requestId,
        displayName: nameInTest("Ana"),
        opening: "Once.",
      });
      const { storyId } = await started.json<{ storyId: string }>();

      const response = await send(ana, storyId, {
        text: "Hi.",
        turnVersion: 0,
        startsParagraph: false,
        requestId,
      });

      expect(await readError(response)).toBe("bad_request");
    });
  });

  // A story room that records what it is told.
  function watchedRoom() {
    const notify = vi.fn<() => Promise<void>>(() => Promise.resolve());

    return { notify, env: { ...testEnv.env, STORY_ROOM: { getByName: () => ({ notify }) } } };
  }

  async function expectRoomToldOnce(
    { notify }: ReturnType<typeof watchedRoom>,
    browser: Browser,
    storyId: string,
  ): Promise<void> {
    await Promise.all(browser.backgroundWork);
    const version = await turnVersion(storyId);

    expect(notify.mock.calls).toEqual([
      [{ version }, { storyId, origin: "http://localhost", deadline: T0 + TURN_WINDOW_MS }],
    ]);
  }

  // The starter of a waiting story, who gets the turn when somebody else writes in it.
  async function subscribedStarter() {
    const { ana, storyId } = await waitingStory();
    const endpoint = `https://fcm.googleapis.com/fcm/send/${storyId}`;
    await putPushSubscription(ana, {
      endpoint,
      keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) },
    });
    const pushes = () => pushSender.sent.filter((s) => s.subscription.endpoint === endpoint);

    return { storyId, pushes };
  }

  // A send can land and still not be announced, if its Worker fails after the write.
  describe("that has landed unannounced", () => {
    it("tells the room again when sent again, and pushes nobody twice", async () => {
      const { storyId, pushes } = await subscribedStarter();
      const cat = await newUser();
      const body = await firstSend(storyId);
      await send(cat, storyId, body);
      const room = watchedRoom();

      const repeat = await send(cat, storyId, body, room.env);

      expect(repeat.status).toBe(201);
      await expectRoomToldOnce(room, cat, storyId);
      expect(pushes()).toHaveLength(1);
    });

    it("is announced in full when its write commits and then throws", async () => {
      const { storyId, pushes } = await subscribedStarter();
      const cat = await newUser();
      const room = watchedRoom();
      const env = { ...room.env, DB: losingWriteAnswer(testEnv.env.DB) };

      const response = await send(cat, storyId, await firstSend(storyId), env);

      expect(response.status).toBe(201);
      expect((await writtenBy(cat)).passages).toBe(1);
      await expectRoomToldOnce(room, cat, storyId);
      expect(pushes()).toHaveLength(1);
    });
  });

  describe("refused", () => {
    it.each<[string, string, Partial<CreatePassageRequest>]>([
      ["invalid_passage", "has no words", { text: "  " }],
      ["text_not_allowed", "has a refused word", { text: `A ${REFUSED_WORD}.` }],
      ["stale_turn", "knew of an older passage", { lastPassageId: "gone" }],
      ["bad_request", "names no passage", { lastPassageId: undefined }],
    ])("answers %s to a newcomer whose send %s, and writes nothing", async (code, _why, bad) => {
      const { storyId } = await waitingStory();
      const cat = await newUser();

      const response = await send(cat, storyId, await firstSend(storyId, bad));

      expect(await readError(response)).toBe(code);
      expect(await writtenBy(cat)).toEqual(NOTHING);
    });

    it.each([
      ["legal_document_acceptance_missing", { copyrightTermsVersion: 99 }],
      [
        "legal_document_acceptance_missing",
        { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION, termsOfServiceVersion: 99 },
      ],
      ["invalid_display_name", { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION }],
      [
        "text_not_allowed",
        { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION, displayName: REFUSED_WORD },
      ],
    ])("answers %s to the join %o, and writes nothing", async (code, join) => {
      const { storyId } = await waitingStory();
      const cat = await newUser();
      const terms = { termsOfServiceVersion: currentVersion("terms-of-service").version };

      const response = await send(
        cat,
        storyId,
        await firstSend(storyId, { join: { ...terms, ...join } }),
      );

      expect(await readError(response)).toBe(code);
      expect(await writtenBy(cat)).toEqual(NOTHING);
    });

    // A join without a passage numbers a taken default name, for clients that can't ask for another.
    it("answers name_taken for a default name somebody there has, with none sent", async () => {
      const { ana, storyId } = await waitingStory();
      const cat = newBrowser();
      await createStory(cat, ana.displayName ?? "");

      const response = await send(
        cat,
        storyId,
        await firstSend(storyId, { join: { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION } }),
      );

      expect(await readError(response)).toBe("name_taken");
    });

    it("creates no user for a send without one", async () => {
      const { storyId } = await waitingStory();
      const nobody = newBrowser();

      const response = await send(nobody, storyId, await firstSend(storyId));

      expect(await readError(response)).toBe("legal_document_acceptance_missing");
      expect(nobody.cookies.size).toBe(0);
    });

    // Each of these would otherwise write twice in a row.
    it("answers not_your_turn to the starter alone, and to the last writer after leaving", async () => {
      const { ana, storyId } = await waitingStory();
      const alone = await send(ana, storyId, await firstSend(storyId));
      const ben = newBrowser();
      await joinStory(ben, storyId);
      await ben.post(`/api/stories/${storyId}/passages`, {
        text: "Hi.",
        turnVersion: 1,
        startsParagraph: false,
      });
      await ben.post(`/api/stories/${storyId}/leave`, {});
      await ana.post(`/api/stories/${storyId}/leave`, {});

      const back = await send(ben, storyId, await firstSend(storyId));

      expect(await readError(alone)).toBe("not_your_turn");
      expect(await readError(back)).toBe("not_your_turn");
      expect((await writtenBy(ben)).participants).toBe(0);
    });

    it("answers not_your_turn to a newcomer once somebody holds the turn", async () => {
      const { storyId } = await twoPersonStory();
      const cat = await newUser();

      const response = await send(cat, storyId, await firstSend(storyId));

      expect(await readError(response)).toBe("not_your_turn");
      expect(await writtenBy(cat)).toEqual(NOTHING);
    });

    // Cat lost the turn, the story moved on, and Cat reserved it again from another page.
    it("answers stale_turn to an old page after the turn was lost and reserved again", async () => {
      const { ana, storyId } = await waitingStory();
      const cat = newBrowser();
      await reserveTurn(cat, storyId);
      const old = await firstSend(storyId);
      const ben = newBrowser();
      await joinStory(ben, storyId);
      clock.now = T0 + TURN_WINDOW_MS / 2;
      await ben.post(`/api/stories/${storyId}/passages`, {
        text: "Ben.",
        turnVersion: (await readStory(ben, storyId)).turn.version,
        startsParagraph: false,
      });
      await ben.post(`/api/stories/${storyId}/leave`, {});
      await ana.post(`/api/stories/${storyId}/passages`, {
        text: "Ana.",
        turnVersion: (await readStory(ana, storyId)).turn.version,
        startsParagraph: false,
      });
      await reserveTurn(cat, storyId);

      expect(await readError(await send(cat, storyId, old))).toBe("stale_turn");
      expect((await writtenBy(cat)).passages).toBe(0);
    });
  });

  async function sendAfter(
    change: (storyId: string, cat: Browser, body: CreatePassageRequest) => Promise<unknown>,
  ) {
    const { storyId } = await waitingStory();
    const cat = await newUser();
    const body = await firstSend(storyId);
    const db = beforeWrite(testEnv.env.DB, () => change(storyId, cat, body));
    const response = await send(cat, storyId, body, { ...testEnv.env, DB: db });

    return { response, cat };
  }

  // A statement that matches no row doesn't undo the ones before it, so each must test for itself.
  describe("that loses to another write", () => {
    it("answers name_taken when the name has just been taken, and writes nothing", async () => {
      const { response, cat } = await sendAfter((storyId, _cat, { join }) =>
        testEnv.env.DB.prepare(
          "UPDATE participants SET display_name_key = lower(?) WHERE story_id = ?",
        )
          .bind(join?.displayName, storyId)
          .run(),
      );

      expect(await readError(response)).toBe("name_taken");
      expect(await writtenBy(cat)).toEqual(NOTHING);
    });

    it("answers user_suspended to one just suspended, and writes nothing", async () => {
      const { response, cat } = await sendAfter(async (_storyId, browser) =>
        testEnv.env.DB.prepare("UPDATE users SET suspended_at = 1 WHERE id = ?")
          .bind(await userIdOf(testEnv.env.DB, browser))
          .run(),
      );

      expect(await readError(response)).toBe("user_suspended");
      expect(await writtenBy(cat)).toEqual(NOTHING);
    });

    it("is weighed again when the version moved, and lands", async () => {
      const { response, cat } = await sendAfter((storyId) =>
        testEnv.env.DB.prepare("UPDATE stories SET turn_version = turn_version + 1 WHERE id = ?")
          .bind(storyId)
          .run(),
      );

      expect(response.status).toBe(201);
      expect((await writtenBy(cat)).passages).toBe(1);
    });
  });

  it("seats the reserver as the last writer the story holds, with no story_full", async () => {
    const { storyId } = await waitingStory();
    const cat = newBrowser();
    await reserveTurn(cat, storyId);
    // Written straight to D1, as fifty joins through the API are slow. The reserved place is 1.
    const positions = Array.from({ length: MAX_PARTICIPANTS - 2 }, (_, index) => index + 2);
    const db = testEnv.env.DB;
    await db.batch(
      positions.flatMap((position) => {
        const id = `${storyId}-${String(position)}`;

        return [
          db
            .prepare("INSERT INTO users (id, browser_token_hash, created_at) VALUES (?, ?, 0)")
            .bind(id, id),
          db
            .prepare(
              `INSERT INTO participants
                 (id, story_id, position, user_id, joined_at, display_name, display_name_key)
               VALUES (?, ?, ?, ?, 0, ?, ?)`,
            )
            .bind(id, storyId, position, id, id, id),
        ];
      }),
    );

    const response = await send(cat, storyId, await firstSend(storyId));

    expect(response.status).toBe(201);
    expect(
      await rows("SELECT 1 FROM participants WHERE story_id = ? AND left_at IS NULL", storyId),
    ).toHaveLength(MAX_PARTICIPANTS);
  });

  it("refuses a passage in a way release 1.0.0 reads as the code alone", async () => {
    const { ben, storyId } = await twoPersonStory();

    const response = await send(ben, storyId, {
      text: `A ${REFUSED_WORD}.`,
      turnVersion: 1,
      startsParagraph: false,
    });

    expect(release1TextRefusalSchema.parse(await response.json())).toEqual({
      error: "text_not_allowed",
    });
  });

  // The iPhone app of release 1.0.0 sends none of the new fields.
  it("takes a passage as release 1.0.0 sends it, and answers what that app can read", async () => {
    const { ben, storyId } = await twoPersonStory();

    const response = await send(ben, storyId, {
      text: "Hi.",
      turnVersion: 1,
      startsParagraph: false,
    });

    expect(response.status).toBe(201);
    expect(Object.keys(await response.json<object>())).toEqual(["passageId"]);
    const view: unknown = await (await ben.get(`/api/stories/${storyId}`)).json();
    expect(release1StoryViewSchema.parse(view).passages).toHaveLength(2);
  });
});
