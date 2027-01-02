import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  release1LeftStoryErrorBodySchema,
  release1MyStoriesResponseSchema,
  release1NotParticipantErrorBodySchema,
  release1StoryViewSchema,
} from "../../shared/fixtures/level5/release1Schemas";
import { createPassageResponseSchema, myStoriesResponseSchema } from "../../shared/api";
import {
  EMPTY_RESERVATION_MS,
  MAX_PARTICIPANTS,
  RESERVED_TURN_MS,
  TURN_WINDOW_MS,
} from "../../shared/validation";
import { WRITING_ATTEMPTS } from "../config";
import { addParticipant, loadStory, saveTurn, type Db } from "../db/storyRepo";
import { copyrightTermsLegalDocumentAcceptance } from "../stories/legalDocumentAcceptance";
import { passTimedOutTurn } from "../stories/turnTimeout";
import { fakeProvider } from "../suggestions/fake";
import {
  COPYRIGHT_TERMS_VERSION,
  createBrowser,
  createStory,
  createTestApp,
  joinStory,
  nameInTest,
  readError,
  readStory,
  T0,
  type Browser,
  type Clock,
} from "../testing/browser";
import { createFakePushSender } from "../testing/fakePushSender";
import { beforeWrite, gateLoads } from "../testing/gatedDb";
import { putPushSubscription } from "../testing/pushSubscriptions";
import { reserveTurn, sendWriting } from "../testing/reservations";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { displayNameInput, insertUser, userIdOf } from "../testing/users";

const UNTIL = T0 + RESERVED_TURN_MS;
const NOT_YOUR_TURN = [403, "not_your_turn"];

function passage(turnVersion: number) {
  return { text: "Then the tide came in.", turnVersion, startsParagraph: false };
}

const ordinary = (holder: string, endsAt: number, holderIsWriting = false) => ({
  holderName: nameInTest(holder),
  holderIsWriting,
  endsAt,
});
const noHolder = { holderName: null, holderIsWriting: false, endsAt: null };
const held = (next: string | null, endsAt: number | null, isWriting = true) => ({
  ...noHolder,
  reservedTurn: {
    isMine: false,
    isWriting,
    nextHolderName: next === null ? null : nameInTest(next),
    endsAt,
  },
});

// The turn once the reserved time has passed: `next` holds it, and the reserver may still finish.
const open = (next: string, since: number) => ({
  ...ordinary(next, since + TURN_WINDOW_MS),
  reservedTurn: { isMine: false, isWriting: true, nextHolderName: nameInTest(next), endsAt: since },
});

describe("a reserved turn", () => {
  let testEnv: TestEnv;
  let env: Env;
  const clock: Clock = { now: T0 };
  const sender = createFakePushSender();
  const room = {
    notify: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    refresh: vi.fn<() => Promise<void>>(() => Promise.resolve()),
  };
  const app = createTestApp(clock, undefined, fakeProvider, undefined, sender);

  beforeAll(async () => {
    testEnv = await createTestEnv();
    env = Object.assign({}, testEnv.env, { STORY_ROOM: { getByName: () => room } });
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  const newBrowser = () => createBrowser(app, env);

  async function newUser(): Promise<Browser> {
    const browser = newBrowser();
    expect((await browser.put("/api/users/me", {})).status).toBe(204);

    return browser;
  }

  // Ana starts a story, which then waits, and Dan reserves its turn.
  async function reservedStory() {
    clock.now = T0;
    const ana = newBrowser();
    const dan = newBrowser();
    const storyId = await createStory(ana, nameInTest("Ana"));
    await reserveTurn(dan, storyId);

    return { ana, dan, storyId };
  }

  // Ben joins behind Dan, whose time then runs from T0.
  async function storyWithNextWriter() {
    const { ana, dan, storyId } = await reservedStory();
    const ben = newBrowser();
    const benId = await joinStory(ben, storyId, nameInTest("Ben"));

    return { ana, ben, benId, dan, storyId };
  }

  async function storedStory(storyId: string) {
    const loaded = await loadStory(testEnv.env.DB, storyId);
    if (loaded === null) {
      throw new Error("The story is missing");
    }

    return loaded;
  }

  function run(sql: string, ...values: (string | number)[]) {
    return testEnv.env.DB.prepare(sql)
      .bind(...values)
      .run();
  }

  async function pushedTo(...browsers: Browser[]): Promise<string[]> {
    await Promise.all(browsers.flatMap((browser) => browser.backgroundWork));

    return sender.sent.splice(0).map(({ subscription }) => subscription.endpoint);
  }

  function fireAlarm(storyId: string) {
    const input = { storyId, origin: "https://andthen.test", now: clock.now };

    return passTimedOutTurn(testEnv.env.DB, () => sender, input);
  }

  // Ben's turn has started, and Dan may still finish first.
  async function openTurn() {
    const story = await storyWithNextWriter();
    clock.now = UNTIL + 1000;
    await fireAlarm(story.storyId);
    const { version } = await turnOf(story.ben, story.storyId);

    return { ...story, version };
  }

  // `action` runs between the load of the request that is sent with this and its write.
  function meanwhile(action: () => Promise<unknown>): Env {
    return Object.assign({}, env, { DB: beforeWrite(testEnv.env.DB, action) });
  }

  async function emptiedAt(storyId: string): Promise<number | null> {
    return (await storedStory(storyId)).story.reservedEmptiedAt;
  }

  // Every batch is a load, and each is followed by a write that gets in before this one's.
  function outpaced(storyId: string, lostRaces: number) {
    const db = testEnv.env.DB;
    let loads = 0;

    return Object.assign({}, env, {
      DB: {
        prepare: (query: string) => db.prepare(query),
        batch: async <T>(statements: D1PreparedStatement[]) => {
          const results = await db.batch<T>(statements);
          loads += 1;
          if (loads <= lostRaces) {
            await run("UPDATE stories SET turn_version = turn_version + 1 WHERE id = ?", storyId);
          }

          return results;
        },
      },
    });
  }

  async function ordinaryTurn() {
    clock.now = T0;
    const ana = newBrowser();
    const ben = newBrowser();
    const storyId = await createStory(ana, nameInTest("Ana"));
    await joinStory(ben, storyId, nameInTest("Ben"));
    await Promise.all(ben.backgroundWork);
    room.notify.mockClear();
    room.refresh.mockClear();

    return { ana, ben, storyId };
  }

  // Writes writers straight to D1, until the story has `count`. The reserved place is 1.
  async function fillTo(storyId: string, count: number): Promise<void> {
    const db = testEnv.env.DB;
    const positions = Array.from({ length: count - 1 }, (_, index) => index + 2);
    await Promise.all(
      positions.map((position) => insertUser(db, `${storyId}-${String(position)}`)),
    );
    await db.batch([
      ...positions.map((position) => {
        const id = `${storyId}-${String(position)}`;

        return db
          .prepare(
            `INSERT INTO participants (id, story_id, position, user_id, joined_at, display_name,
               display_name_key) VALUES (?, ?, ?, ?, 0, ?, ?)`,
          )
          .bind(id, storyId, position, id, id, id);
      }),
      db.prepare("UPDATE stories SET reserved_until = ? WHERE id = ?").bind(UNTIL, storyId),
    ]);
  }

  // Messages sent to the story's open pages since this was last asked.
  async function liveMessages(...browsers: Browser[]): Promise<number> {
    await Promise.all(browsers.flatMap((browser) => browser.backgroundWork));
    const count = room.notify.mock.calls.length + room.refresh.mock.calls.length;
    room.notify.mockClear();
    room.refresh.mockClear();

    return count;
  }

  // Ana starts a story and Eve only holds its link. Dan, who has a default name from a story of his
  // own, reserves its turn. Every check is on the whole body Eve gets, so nothing else can ride along.
  async function linkedStory() {
    clock.now = T0;
    const ana = newBrowser();
    const dan = newBrowser();
    const eve = newBrowser();
    await createStory(dan, nameInTest("Dan"));
    const storyId = await createStory(ana, nameInTest("Ana"), "The lamp went out.");
    const [opening] = (await readStory(ana, storyId)).passages;
    const danUserId = await userIdOf(testEnv.env.DB, dan);
    const secrets = [danUserId, nameInTest("Dan")];
    // Writers who have left, who are refused with more than someone who never joined.
    const leavers: Browser[] = [];
    let passageCount = 1;
    let lastPassageId = opening?.id;

    async function shows(turn: object, writers: string[]) {
      const { status, text, body } = await readFromOutside(eve, storyId);
      expect(status).toBe(403);
      expect(body).toEqual({
        error: "not_participant",
        opening: "The lamp went out.",
        openingAuthorId: opening?.authorId,
        writerNames: writers.map(nameInTest),
        passageCount,
        lastPassageId,
        turn,
      });
      for (const secret of secrets) {
        expect(text).not.toContain(secret);
      }
      expect(release1NotParticipantErrorBodySchema.safeParse(body).success).toBe(true);
      for (const leaver of leavers) {
        const left = await readFromOutside(leaver, storyId);
        expect(left.body).toMatchObject({ error: "left_story", passageCount, turn });
        for (const secret of secrets) {
          expect(left.text).not.toContain(secret);
        }
      }
    }

    // As `shows`, for a change a request made, which the open pages are told of.
    async function sees(turn: object, writers: string[], ...actors: Browser[]) {
      expect(await liveMessages(ana, dan, ...actors)).toBeGreaterThan(0);
      await shows(turn, writers);
    }

    async function addPassage(writer: Browser, text: string) {
      const { version } = await turnOf(writer, storyId);
      const response = await writer.post(`/api/stories/${storyId}/passages`, {
        text,
        turnVersion: version,
        startsParagraph: false,
      });
      expect(response.status).toBe(201);
      secrets.push(text);
      passageCount += 1;
      lastPassageId = createPassageResponseSchema.parse(await response.json()).passageId;
    }

    return { ana, dan, storyId, leavers, shows, sees, addPassage };
  }

  describe("what someone with the link sees", () => {
    // One story through the reserved turn's events, each checked with its live message.
    it("changes with each event, and never holds a later passage or the reserver", async () => {
      const { ana, dan, storyId, leavers, shows, sees, addPassage } = await linkedStory();
      const ben = newBrowser();
      const cal = newBrowser();

      await reserveTurn(dan, storyId);
      await sees(held(null, null), ["Ana"]);
      await sendWriting(dan, storyId, false);
      await sees(held(null, null, false), ["Ana"]);
      await sendWriting(dan, storyId);
      await sees(held(null, null), ["Ana"]);

      await joinStory(ben, storyId, nameInTest("Ben"));
      await sees(held("Ben", UNTIL), ["Ana", "Ben"], ben);
      expect((await ben.post(`/api/stories/${storyId}/leave`, {})).status).toBe(204);
      leavers.push(ben);
      await sees(held(null, null), ["Ana"], ben);
      await joinStory(cal, storyId, nameInTest("Cal"));
      await sees(held("Cal", UNTIL), ["Ana", "Cal"], cal);

      // The alarm saved the move, which is when the room sends its message.
      clock.now = UNTIL + 1000;
      expect((await fireAlarm(storyId)).saved).toBe(true);
      await shows(open("Cal", UNTIL), ["Ana", "Cal"]);

      const typed = clock.now;
      await sendWriting(cal, storyId);
      await sees(ordinary("Cal", typed + TURN_WINDOW_MS, true), ["Ana", "Cal"], cal);
      await sendWriting(cal, storyId, false);
      await sees(ordinary("Cal", typed + TURN_WINDOW_MS), ["Ana", "Cal"], cal);

      await addPassage(cal, "Somebody struck a match.");
      await sees(ordinary("Ana", clock.now + TURN_WINDOW_MS), ["Ana", "Cal"], cal);

      const fay = newBrowser();
      await joinStory(fay, storyId, nameInTest("Fay"));
      await sees(ordinary("Ana", clock.now + TURN_WINDOW_MS), ["Ana", "Cal", "Fay"], fay);
      const { version } = await turnOf(cal, storyId);
      const skipped = await cal.post(`/api/stories/${storyId}/skip`, { turnVersion: version });
      expect(skipped.status).toBe(204);
      await sees(ordinary("Fay", clock.now + TURN_WINDOW_MS), ["Ana", "Cal", "Fay"], cal);

      clock.now += TURN_WINDOW_MS;
      expect((await fireAlarm(storyId)).saved).toBe(true);
      // The alarm is not a request, so the message it would have the room send is counted as saved.
      await liveMessages(ana, cal, fay);
      await shows(ordinary("Ana", clock.now + TURN_WINDOW_MS), ["Ana", "Cal", "Fay"]);
      await addPassage(ana, "The room was empty.");
      await sees(ordinary("Cal", clock.now + TURN_WINDOW_MS), ["Ana", "Cal", "Fay"], ana);
    });

    // Dan may still finish first, while the turn of the writer after him runs.
    it("changes with each event once the reserved time has passed", async () => {
      const { ana, dan, storyId, leavers, shows, sees, addPassage } = await linkedStory();
      const ben = newBrowser();
      const cal = newBrowser();
      await reserveTurn(dan, storyId);
      await joinStory(ben, storyId, nameInTest("Ben"));
      await joinStory(cal, storyId, nameInTest("Cal"));
      clock.now = UNTIL + 1000;
      await fireAlarm(storyId);
      await liveMessages(ana, dan, ben, cal);
      await shows(open("Ben", UNTIL), ["Ana", "Ben", "Cal"]);

      const { version } = await turnOf(cal, storyId);
      const skipped = await cal.post(`/api/stories/${storyId}/skip`, { turnVersion: version });
      expect(skipped.status).toBe(204);
      await sees(open("Cal", clock.now), ["Ana", "Ben", "Cal"], cal);

      clock.now += 1000;
      expect((await cal.post(`/api/stories/${storyId}/leave`, {})).status).toBe(204);
      leavers.push(cal);
      await sees(open("Ben", clock.now), ["Ana", "Ben"], cal);

      await addPassage(ben, "A door slammed.");
      await sees(ordinary("Ana", clock.now + TURN_WINDOW_MS), ["Ana", "Ben"], ben);
    });

    it("changes when the turn of the writer after a reserver runs out", async () => {
      const { ana, dan, storyId, shows } = await linkedStory();
      const ben = newBrowser();
      const cal = newBrowser();
      await reserveTurn(dan, storyId);
      await joinStory(ben, storyId, nameInTest("Ben"));
      await joinStory(cal, storyId, nameInTest("Cal"));
      clock.now = UNTIL;
      await fireAlarm(storyId);
      await liveMessages(ana, dan, ben, cal);

      clock.now = UNTIL + TURN_WINDOW_MS;
      expect((await fireAlarm(storyId)).saved).toBe(true);

      await shows(ordinary("Cal", clock.now + TURN_WINDOW_MS), ["Ana", "Ben", "Cal"]);
    });

    it("changes when an emptied box or joining without a passage ends a reservation", async () => {
      const { ana, dan, storyId, sees } = await linkedStory();
      await reserveTurn(dan, storyId);
      await sendWriting(dan, storyId, false);
      await liveMessages(ana, dan);

      clock.now = T0 + EMPTY_RESERVATION_MS;
      expect((await fireAlarm(storyId)).saved).toBe(true);
      const released = await readFromOutside(newBrowser(), storyId);
      expect(released.body).toMatchObject({ turn: noHolder });

      await sendWriting(dan, storyId);
      await sees(held(null, null), ["Ana"]);
      await joinStory(dan, storyId, nameInTest("Dan"));
      const joined = await readFromOutside(newBrowser(), storyId);
      expect(await liveMessages(dan)).toBeGreaterThan(0);
      expect(joined.body).toMatchObject({ turn: ordinary("Dan", clock.now + TURN_WINDOW_MS) });
    });

    // A reserver is outside the story, whether they never joined it or left it.
    it("tells a reserver that the turn is theirs, in both refusals", async () => {
      const { ana, dan, storyId } = await reservedStory();

      const stranger = await readFromOutside(dan, storyId);
      expect(stranger.body).toMatchObject({
        error: "not_participant",
        turn: { reservedTurn: { isMine: true } },
      });

      const ben = newBrowser();
      await joinStory(ben, storyId, nameInTest("Ben"));
      await ben.post(`/api/stories/${storyId}/leave`, {});
      clock.now = T0 + EMPTY_RESERVATION_MS;
      await sendWriting(dan, storyId, false);
      clock.now += EMPTY_RESERVATION_MS;
      await fireAlarm(storyId);
      await sendWriting(ben, storyId);

      const left = await readFromOutside(ben, storyId);
      expect(left.body).toMatchObject({
        error: "left_story",
        passageCount: 1,
        turn: { reservedTurn: { isMine: true } },
      });
      expect(left.text).not.toContain((await readStory(ana, storyId)).participants[0]?.id);
      expect(release1LeftStoryErrorBodySchema.safeParse(left.body).success).toBe(true);
    });
  });

  describe("PUT /api/users/me", () => {
    it("makes one user and its cookie, however often it is sent", async () => {
      const browser = newBrowser();

      const first = await browser.put("/api/users/me", {});
      const userId = await userIdOf(testEnv.env.DB, browser);
      const second = await browser.put("/api/users/me", {});

      expect([first.status, second.status]).toEqual([204, 204]);
      expect(await userIdOf(testEnv.env.DB, browser)).toBe(userId);
    });

    it("refuses a body with fields, and makes no user", async () => {
      const browser = newBrowser();

      const response = await browser.put("/api/users/me", { displayName: "Ana" });

      expect(await refusal(response)).toEqual([400, "bad_request"]);
      expect(browser.cookies.size).toBe(0);
    });
  });

  describe("PUT /api/stories/:storyId/writing", () => {
    it("reserves the turn of a waiting story, and tells its pages without saying who", async () => {
      const { ana, dan, storyId } = await reservedStory();

      const view = await readStory(ana, storyId);

      expect(view.turn).toEqual({
        holderId: null,
        endsAt: null,
        version: 1,
        reservedTurn: { isMine: false, isWriting: true, nextHolderId: null, endsAt: null },
      });
      expect(JSON.stringify(view)).not.toContain(await userIdOf(testEnv.env.DB, dan));
      expect(room.notify).toHaveBeenLastCalledWith(
        { version: 1 },
        expect.objectContaining({ storyId, deadline: null }),
      );
    });

    it("marks the story as reserved in the list of stories", async () => {
      const { ana } = await reservedStory();

      const { stories } = myStoriesResponseSchema.parse(
        await (await ana.get("/api/stories")).json(),
      );

      expect(stories[0]).toMatchObject({ holderName: null, reservedTurn: { isMine: false } });
    });

    it("refuses anyone but the next to write", async () => {
      const { ana, dan, storyId } = await reservedStory();

      expect(await refusal(await sendWriting(ana, storyId))).toEqual(NOT_YOUR_TURN);
      expect(await refusal(await sendWriting(await newUser(), storyId))).toEqual(NOT_YOUR_TURN);
      expect((await sendWriting(dan, storyId)).status).toBe(204);
    });

    it("refuses a browser with no user, and gives it no cookie", async () => {
      const storyId = await createStory(newBrowser());
      const stranger = newBrowser();

      expect(await refusal(await sendWriting(stranger, storyId))).toEqual([404, "not_found"]);
      expect(stranger.cookies.size).toBe(0);
    });

    it("refuses an unknown story, a body of another shape and a suspended user", async () => {
      const dan = await newUser();
      const storyId = await createStory(newBrowser());

      expect(await refusal(await sendWriting(dan, "zzzzz"))).toEqual([404, "not_found"]);
      expect(
        await refusal(await dan.put(`/api/stories/${storyId}/writing`, { isWriting: 1 })),
      ).toEqual([400, "bad_request"]);

      await run(
        "UPDATE users SET suspended_at = 1 WHERE id = ?",
        await userIdOf(testEnv.env.DB, dan),
      );
      expect(await refusal(await sendWriting(dan, storyId))).toEqual([403, "user_suspended"]);
    });

    it("gives the turn to one of two people who start writing at once", async () => {
      clock.now = T0;
      const storyId = await createStory(newBrowser());
      const people = [await newUser(), await newUser()];
      const racing = Object.assign({}, env, { DB: gateLoads(testEnv.env.DB, 2) });

      const responses = await Promise.all(
        people.map((person) =>
          person.put(`/api/stories/${storyId}/writing`, { isWriting: true }, { env: racing }),
        ),
      );

      expect(responses.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([204, 403]);
      expect((await storedStory(storyId)).state.turnVersion).toBe(1);
    });

    it("reads the story again when another write gets in first, and gives up after three", async () => {
      const storyId = await createStory(newBrowser());
      const dan = await newUser();
      const send = (lostRaces: number) =>
        dan.put(
          `/api/stories/${storyId}/writing`,
          { isWriting: true },
          { env: outpaced(storyId, lostRaces) },
        );

      expect(await refusal(await send(WRITING_ATTEMPTS))).toEqual([409, "stale_turn"]);
      expect((await storedStory(storyId)).state.reservation).toBeNull();
      expect((await send(WRITING_ATTEMPTS - 1)).status).toBe(204);
      expect((await storedStory(storyId)).state.reservation).not.toBeNull();
    });

    // The route reads the user first, so only the write's own test stands in the way here.
    it("reserves nothing for a user suspended after the story was read", async () => {
      const storyId = await createStory(newBrowser());
      const { state } = await storedStory(storyId);
      const reserverUserId = await insertUser(testEnv.env.DB, `${storyId}-suspended`);
      await run("UPDATE users SET suspended_at = 1 WHERE id = ?", reserverUserId);

      const saved = await saveTurn(testEnv.env.DB, {
        storyId,
        loadedVersion: state.turnVersion,
        next: {
          ...state,
          turnVersion: 1,
          reservation: { position: 1, until: null, emptiedAt: null },
        },
        reserverUserId,
      });

      expect(saved).toBe(false);
      expect((await storedStory(storyId)).state).toEqual(state);
    });
  });

  describe("an emptied text box", () => {
    it("keeps the turn for a moment, in which more words win it back", async () => {
      const { ana, dan, storyId } = await reservedStory();

      expect((await sendWriting(dan, storyId, false)).status).toBe(204);
      expect((await turnOf(ana, storyId)).reservedTurn?.isWriting).toBe(false);
      expect(room.notify).toHaveBeenLastCalledWith(
        { version: 2 },
        expect.objectContaining({ deadline: T0 + EMPTY_RESERVATION_MS }),
      );

      clock.now = T0 + EMPTY_RESERVATION_MS - 1;
      expect((await sendWriting(dan, storyId)).status).toBe(204);
      clock.now += EMPTY_RESERVATION_MS;
      expect((await turnOf(ana, storyId)).reservedTurn?.isWriting).toBe(true);
    });

    it("gives the turn up after that, to whoever starts writing next", async () => {
      const { ana, dan, storyId } = await reservedStory();
      await sendWriting(dan, storyId, false);

      clock.now = T0 + EMPTY_RESERVATION_MS;

      expect((await turnOf(ana, storyId)).reservedTurn).toBeUndefined();
      expect((await sendWriting(await newUser(), storyId)).status).toBe(204);
      expect(await refusal(await sendWriting(dan, storyId))).toEqual(NOT_YOUR_TURN);
    });
  });

  describe("a writer who joins behind it", () => {
    it("waits ten minutes, then has the turn", async () => {
      const { ben, benId, dan, storyId } = await storyWithNextWriter();
      expect(await turnOf(ben, storyId)).toEqual({
        holderId: null,
        endsAt: null,
        version: 2,
        reservedTurn: { isMine: false, isWriting: true, nextHolderId: benId, endsAt: UNTIL },
      });

      clock.now = UNTIL;

      expect(await turnOf(ben, storyId)).toEqual({
        holderId: benId,
        holderIsWriting: false,
        endsAt: UNTIL + TURN_WINDOW_MS,
        version: 3,
        reservedTurn: { isMine: false, isWriting: true, nextHolderId: benId, endsAt: UNTIL },
      });
      expect((await sendWriting(dan, storyId)).status).toBe(204);
    });

    it("ends the reservation with their first letter, and starts their turn again", async () => {
      const { ben, benId, dan, storyId } = await storyWithNextWriter();
      clock.now = UNTIL + 1000;

      expect((await sendWriting(ben, storyId)).status).toBe(204);

      expect(await turnOf(ben, storyId)).toEqual({
        holderId: benId,
        holderIsWriting: true,
        endsAt: clock.now + TURN_WINDOW_MS,
        version: 4,
      });
      expect(await refusal(await sendWriting(dan, storyId))).toEqual(NOT_YOUR_TURN);
      expect((await storedStory(storyId)).story.reservedUserId).toBeNull();
    });

    it("is told by the alarm of a turn that time started, though the reserver's box changed first", async () => {
      const { ben, dan, storyId } = await storyWithNextWriter();
      const endpoint = await subscribe(ben, "ben-told-by-the-alarm");
      await pushedTo(ben);
      clock.now = UNTIL + 1000;
      room.notify.mockClear();

      await sendWriting(dan, storyId, false);
      await Promise.all(dan.backgroundWork);

      // The turn is saved as it was, so the room hears of the moment that has passed.
      expect(room.notify).toHaveBeenCalledWith(
        { version: 2 },
        expect.objectContaining({ deadline: UNTIL }),
      );
      await fireAlarm(storyId);
      expect(await pushedTo()).toEqual([endpoint]);
    });

    it("is told nothing of the turn that their own first letter starts again", async () => {
      const { ben, storyId } = await storyWithNextWriter();
      await subscribe(ben, "ben-first-letter");
      await pushedTo(ben);
      clock.now = UNTIL + 1000;

      await sendWriting(ben, storyId);

      expect(await pushedTo(ben)).toEqual([]);
    });

    it("is told once of a turn that time started, when a join saves it before the alarm", async () => {
      const { ben, storyId } = await storyWithNextWriter();
      const endpoint = await subscribe(ben, "ben-before-the-alarm");
      await pushedTo(ben);
      clock.now = UNTIL + 1000;
      const [cy, eve] = [newBrowser(), newBrowser()];

      await joinStory(cy, storyId);
      await joinStory(eve, storyId);

      expect(await pushedTo(cy, eve)).toEqual([endpoint]);
    });
  });

  describe("the reserver's box once somebody holds the turn", () => {
    it("can be emptied and filled without refusing the holder's passage", async () => {
      const { ben, dan, storyId, version } = await openTurn();

      for (const isWriting of [false, true, false]) {
        expect((await sendWriting(dan, storyId, isWriting)).status).toBe(204);
      }
      clock.now += EMPTY_RESERVATION_MS;
      await fireAlarm(storyId);

      const added = await ben.post(`/api/stories/${storyId}/passages`, passage(version));
      expect(added.status).toBe(201);
    });

    it("does not refuse a passage that is being saved", async () => {
      const { ben, dan, storyId, version } = await openTurn();
      const saving = createBrowser(
        app,
        meanwhile(() => sendWriting(dan, storyId, false)),
      );
      for (const [name, value] of ben.cookies) {
        saving.cookies.set(name, value);
      }

      const added = await saving.post(`/api/stories/${storyId}/passages`, passage(version));

      expect(added.status).toBe(201);
    });

    it("does not refuse a join that is being saved, which keeps the box as it is", async () => {
      const { dan, storyId } = await openTurn();
      const eve = createBrowser(
        app,
        meanwhile(() => sendWriting(dan, storyId, false)),
      );

      await joinStory(eve, storyId, nameInTest("Eve"));

      expect(await emptiedAt(storyId)).toBe(clock.now);
    });

    it("is not emptied again by a join that loaded the story first", async () => {
      const { dan, storyId } = await openTurn();
      await sendWriting(dan, storyId, false);
      const eve = createBrowser(
        app,
        meanwhile(() => sendWriting(dan, storyId)),
      );

      await joinStory(eve, storyId, nameInTest("Eve"));

      expect(await emptiedAt(storyId)).toBeNull();
    });

    it("is not emptied again by an alarm that loaded before it was filled", async () => {
      const { dan, storyId } = await openTurn();
      await sendWriting(dan, storyId, false);
      const emptied = clock.now;

      // The box is filled after the alarm has read the story, and before it saves.
      const db = testEnv.env.DB;
      const filledAfterTheLoad: Db = {
        prepare: (query) => db.prepare(query),
        batch: async <T>(statements: D1PreparedStatement[]) => {
          const results = await db.batch<T>(statements);
          await sendWriting(dan, storyId);

          return results;
        },
      };

      const outcome = await passTimedOutTurn(filledAfterTheLoad, () => sender, {
        storyId,
        origin: "https://andthen.test",
        now: emptied + EMPTY_RESERVATION_MS,
      });

      expect(outcome.saved).toBe(false);
      expect((await storedStory(storyId)).story.reservedUserId).not.toBeNull();
      expect(await emptiedAt(storyId)).toBeNull();
    });
  });

  describe("the reserver joining without a passage", () => {
    it("gives the turn up to the writer behind them, and takes a place at the end", async () => {
      const { ana, ben, benId, dan, storyId } = await storyWithNextWriter();
      const endpoint = await subscribe(ben, "ben-behind-dan");

      await joinStory(dan, storyId, nameInTest("Dan"));

      const view = await readStory(ana, storyId);
      expect(view.turn).toEqual({
        holderId: benId,
        holderIsWriting: false,
        endsAt: T0 + TURN_WINDOW_MS,
        version: 3,
      });
      expect(view.participants.map(({ displayName }) => displayName)).toEqual(
        ["Ana", "Ben", "Dan"].map(nameInTest),
      );
      expect(await pushedTo(dan)).toEqual([endpoint]);
    });

    it("gives them the turn when nobody else can write", async () => {
      const { dan, storyId } = await reservedStory();

      const danId = await joinStory(dan, storyId, nameInTest("Dan"));

      expect((await turnOf(dan, storyId)).holderId).toBe(danId);
    });
  });

  describe("the holder of an ordinary turn", () => {
    it("shows as writing until they stop, without a new turn version", async () => {
      const { ana, ben, storyId } = await ordinaryTurn();

      await sendWriting(ben, storyId);
      expect(await turnOf(ana, storyId)).toMatchObject({ holderIsWriting: true, version: 1 });
      await sendWriting(ben, storyId, false);
      expect(await turnOf(ana, storyId)).toMatchObject({ holderIsWriting: false, version: 1 });

      expect(room.refresh).toHaveBeenCalledTimes(2);
      expect(room.notify).not.toHaveBeenCalled();
    });

    it("tells nobody when nothing changed", async () => {
      const { ben, storyId } = await ordinaryTurn();

      await sendWriting(ben, storyId, false);
      await sendWriting(ben, storyId);
      await sendWriting(ben, storyId);

      expect(room.refresh).toHaveBeenCalledTimes(1);
    });

    it("stops showing as writing once the turn passes on", async () => {
      const { ana, ben, storyId } = await ordinaryTurn();
      await sendWriting(ben, storyId);
      clock.now = T0 + 1;

      await ben.steps.write(storyId, "Then it rained.");

      expect((await turnOf(ana, storyId)).holderIsWriting).toBe(false);
    });

    it("does not keep the turn past its end by writing", async () => {
      const { ana, ben, storyId } = await ordinaryTurn();
      await joinStory(newBrowser(), storyId);
      await sendWriting(ben, storyId);

      clock.now = T0 + TURN_WINDOW_MS;

      expect(await turnOf(ana, storyId)).toMatchObject({ holderIsWriting: false, version: 3 });
      expect(await refusal(await sendWriting(ben, storyId))).toEqual(NOT_YOUR_TURN);
    });
  });

  describe("the limit of 50 writers", () => {
    it("counts the reserved place for everyone but the reserver", async () => {
      const { dan, storyId } = await reservedStory();
      await fillTo(storyId, MAX_PARTICIPANTS - 1);

      expect(await refusal(await join(newBrowser(), storyId))).toEqual([409, "story_full"]);
      expect((await join(dan, storyId)).status).toBe(201);
      expect((await storedStory(storyId)).activeParticipants).toHaveLength(MAX_PARTICIPANTS);
    });

    it("counts it for someone who comes back, too", async () => {
      const { storyId } = await reservedStory();
      const ben = newBrowser();
      await fillTo(storyId, MAX_PARTICIPANTS - 2);
      await joinStory(ben, storyId, nameInTest("Ben"));
      await ben.steps.leave(storyId);
      expect((await join(newBrowser(), storyId)).status).toBe(201);

      const response = await ben.post(`/api/stories/${storyId}/rejoin`, {});

      expect(await refusal(response)).toEqual([409, "story_full"]);
      expect((await storedStory(storyId)).activeParticipants).toHaveLength(MAX_PARTICIPANTS - 1);
    });

    // The route checks first, so only the write's own count stands in the way here.
    it("is tested again by the write", async () => {
      const { storyId } = await reservedStory();
      await fillTo(storyId, MAX_PARTICIPANTS - 1);
      const loaded = await storedStory(storyId);
      const userId = await insertUser(testEnv.env.DB, `${storyId}-late`);

      const saved = await addParticipant(testEnv.env.DB, {
        storyId,
        loadedVersion: loaded.state.turnVersion,
        next: { ...loaded.state, turnVersion: loaded.state.turnVersion + 1 },
        placeLimit: MAX_PARTICIPANTS - 1,
        participant: { id: `${storyId}-late`, position: loaded.nextPosition, userId },
        displayName: displayNameInput("Late"),
        joinedAt: T0,
        legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance(userId, storyId, T0),
      });

      expect(saved).toBe(false);
    });
  });

  // While this version is going out, and if it is taken back, a Worker that knows nothing of
  // reserved turns writes to the same stories and leaves the columns as they are.
  describe("a story that an older Worker wrote to", () => {
    it("has no reservation once a writer has its place", async () => {
      const { ana, storyId } = await reservedStory();
      const userId = await insertUser(testEnv.env.DB, `${storyId}-old`);
      await run(
        `INSERT INTO participants (id, story_id, position, user_id, joined_at, display_name,
           display_name_key) VALUES (?, ?, 1, ?, 0, 'Old', 'old')`,
        userId,
        storyId,
        userId,
      );

      expect((await turnOf(ana, storyId)).reservedTurn).toBeUndefined();
      const { stories } = myStoriesResponseSchema.parse(
        await (await ana.get("/api/stories")).json(),
      );
      expect(stories[0]?.reservedTurn).toBeUndefined();
    });

    it("has no reservation once a turn has started, and the next write clears what is stored", async () => {
      const { ana, ben, storyId } = await storyWithNextWriter();
      await run(
        "UPDATE stories SET current_position = 2, turn_started_at = ? WHERE id = ?",
        T0 + 5,
        storyId,
      );

      const { turn } = await readStory(ana, storyId);
      expect(turn.holderId).not.toBeNull();
      expect(turn.reservedTurn).toBeUndefined();

      await ben.steps.write(storyId, "An ordinary passage.");
      expect((await storedStory(storyId)).story).toMatchObject({
        reservedUserId: null,
        reservedPosition: null,
        reservedUntil: null,
        reservedEmptiedAt: null,
      });
    });
  });

  // The first release of the app knows nothing of reserved turns. See `docs/api.md`, "Versioning".
  describe("the first release of the app", () => {
    it("sees a story that waits", async () => {
      const { ana, storyId } = await storyWithNextWriter();

      const view = await readAsRelease1(ana, storyId);

      expect(view.turn).toEqual({ holderId: null, endsAt: null, version: 2 });
      const list = release1MyStoriesResponseSchema.parse(
        await (await ana.get("/api/stories")).json(),
      );
      expect(list.stories[0]).toMatchObject({ holderName: null, isMyTurn: false, endsAt: null });
    });

    it("is refused a skip that it sends anyway, as one that came late", async () => {
      const { ana, storyId } = await storyWithNextWriter();
      await joinStory(newBrowser(), storyId);

      const response = await ana.post(`/api/stories/${storyId}/skip`, { turnVersion: 3 });

      expect(await refusal(response)).toEqual([409, "stale_turn"]);
    });

    it("joins, waits its turn, and adds a passage without saying that it writes", async () => {
      const { ana, ben, benId, storyId } = await storyWithNextWriter();
      clock.now = UNTIL;

      const view = await readAsRelease1(ben, storyId);
      expect(view.turn).toEqual({ holderId: benId, endsAt: UNTIL + TURN_WINDOW_MS, version: 3 });
      await ben.steps.write(storyId, "Then it rained.");

      const after = await readAsRelease1(ana, storyId);
      expect(after.passages).toHaveLength(2);
      expect(after.turn).toEqual({
        holderId: after.participants[0]?.id,
        endsAt: UNTIL + TURN_WINDOW_MS,
        version: 4,
      });
      expect((await storedStory(storyId)).story.reservedUserId).toBeNull();
    });

    it("skips the next writer once their turn has started, and not the reserver", async () => {
      const { ana, dan, storyId } = await storyWithNextWriter();
      const cyId = await joinStory(newBrowser(), storyId);
      clock.now = UNTIL + 1000;

      await ana.steps.skip(storyId);

      expect((await readAsRelease1(ana, storyId)).turn).toMatchObject({
        holderId: cyId,
        endsAt: clock.now + TURN_WINDOW_MS,
      });
      expect((await sendWriting(dan, storyId)).status).toBe(204);
    });
  });
});

// Reads the story as someone outside it. The text is kept, so that a test sees every field sent:
// parsing with a schema would drop the ones it doesn't know.
async function readFromOutside(browser: Browser, storyId: string) {
  const response = await browser.get(`/api/stories/${storyId}`);
  const text = await response.text();

  return { status: response.status, text, body: z.unknown().parse(JSON.parse(text)) };
}

async function refusal(response: Response): Promise<[number, string]> {
  return [response.status, await readError(response)];
}

async function turnOf(browser: Browser, storyId: string) {
  return (await readStory(browser, storyId)).turn;
}

async function subscribe(browser: Browser, name: string): Promise<string> {
  const endpoint = `https://fcm.googleapis.com/send/${name}`;
  const response = await putPushSubscription(browser, {
    endpoint,
    keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
  });
  expect(response.status).toBe(204);

  return endpoint;
}

const join = async (browser: Browser, storyId: string) => {
  await browser.steps.acceptTerms();

  return browser.post(`/api/stories/${storyId}/participants`, {
    copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
    displayName: nameInTest("Late"),
  });
};

const readAsRelease1 = async (browser: Browser, storyId: string) =>
  release1StoryViewSchema.parse(await (await browser.get(`/api/stories/${storyId}`)).json());
