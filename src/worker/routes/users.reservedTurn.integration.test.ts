import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { RESERVED_TURN_MS, TURN_WINDOW_MS } from "../../shared/validation";
import { loadStory, saveTurn } from "../db/storyRepo";
import { findUserById, mergeUserInto } from "../db/userRepo";
import { eraseUser } from "../db/deletionRepo";
import {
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
import { createModerator } from "../testing/moderator";
import { reserveTurn, sendWriting } from "../testing/reservations";
import { signSessionToken } from "../testing/sessionToken";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { userIdOf } from "../testing/users";

const ORIGIN = "http://localhost";

// Nobody may hold the turn of a story for good, so a user who goes takes their reservation along.
describe("the turn a user has reserved", () => {
  let testEnv: TestEnv;
  let env: Env;
  const clock: Clock = { now: T0 };
  const app = createTestApp(clock);
  const room = {
    notify: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    refresh: vi.fn<() => Promise<void>>(() => Promise.resolve()),
  };

  beforeAll(async () => {
    testEnv = await createTestEnv();
    env = Object.assign({}, testEnv.env, { STORY_ROOM: { getByName: () => room } });
    vi.spyOn(console, "log").mockImplementation(() => undefined);
  });

  beforeEach(() => {
    clock.now = T0;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await testEnv.dispose();
  });

  const newBrowser = () => createBrowser(app, env, ORIGIN);
  const userId = (browser: Browser) => userIdOf(testEnv.env.DB, browser);

  async function account(clerkUserId: string): Promise<Browser> {
    const browser = newBrowser();
    browser.sessionToken = await signSessionToken(clerkUserId, ORIGIN);
    await browser.steps.acceptTerms();

    return browser;
  }

  async function stored(storyId: string) {
    const loaded = await loadStory(testEnv.env.DB, storyId);
    if (loaded === null) {
      throw new Error("The story is missing");
    }

    return loaded;
  }

  // Ana starts, Dan reserves the turn and Ben waits behind him.
  async function reservedStory(ana = newBrowser(), dan = newBrowser()) {
    const storyId = await createStory(ana, nameInTest("Ana"));
    await reserveTurn(dan, storyId);
    const ben = newBrowser();
    const benId = await joinStory(ben, storyId, nameInTest("Ben"));

    return { ana, ben, benId, dan, storyId };
  }

  // The turn as a page shows it, and who the database says has reserved it.
  async function turnAndReserver(browser: Browser, storyId: string) {
    const { turn } = await readStory(browser, storyId);

    return {
      ...turn,
      reservedTurn: turn.reservedTurn ?? null,
      reserver: (await stored(storyId)).story.reservedUserId,
    };
  }

  const ordinaryTurnOf = (holderId: string) => ({
    holderId,
    endsAt: clock.now + TURN_WINDOW_MS,
    reservedTurn: null,
    reserver: null,
  });

  it("passes on when they are suspended", async () => {
    const { ben, benId, dan, storyId } = await reservedStory();
    clock.now = T0 + 1000;
    const owner = createModerator(app, env);

    const response = await owner.post(`/api/users/${await userId(dan)}/suspend`, {});

    expect(response.status).toBe(204);
    expect(await turnAndReserver(ben, storyId)).toMatchObject(ordinaryTurnOf(benId));
  });

  it("passes on when they delete their data", async () => {
    const { ben, benId, dan, storyId } = await reservedStory();
    clock.now = T0 + 1000;

    expect((await dan.delete("/api/users/me")).status).toBe(204);

    expect(await turnAndReserver(ben, storyId)).toMatchObject(ordinaryTurnOf(benId));
  });

  // Another write to the story gets in after each of the first `lostRaces` loads.
  function outpaced(storyId: string, lostRaces: number): Env {
    const db = testEnv.env.DB;
    let loads = 0;

    return Object.assign({}, env, {
      DB: {
        prepare: (query: string) => db.prepare(query),
        batch: async <T>(statements: D1PreparedStatement[]) => {
          const results = await db.batch<T>(statements);
          loads += 1;
          if (loads <= lostRaces) {
            await db
              .prepare("UPDATE stories SET turn_version = turn_version + 1 WHERE id = ?")
              .bind(storyId)
              .run();
          }

          return results;
        },
      },
    });
  }

  it.each(["suspend", "merge"])(
    "is given up again after a write that got in first, on %s",
    async (how) => {
      const laptop = await account(`user_races_${how}`);
      const { ben, benId, dan, storyId } = await reservedStory(laptop);
      const danId = await userId(dan);
      room.notify.mockClear();
      const act =
        how === "suspend"
          ? (lostRaces: number) =>
              createModerator(app, outpaced(storyId, lostRaces)).post(
                `/api/users/${danId}/suspend`,
                {},
              )
          : async (lostRaces: number) => {
              dan.sessionToken = await signSessionToken(`user_races_${how}`, ORIGIN);

              return dan.put("/api/users/me/account", {}, { env: outpaced(storyId, lostRaces) });
            };

      const refused = await act(100);
      expect([refused.status, await readError(refused)]).toEqual([409, "stale_turn"]);
      expect((await stored(storyId)).story.reservedUserId).toBe(danId);
      expect(room.notify).not.toHaveBeenCalled();

      expect((await act(1)).status).toBe(204);
      expect(await turnAndReserver(ben, storyId)).toMatchObject(ordinaryTurnOf(benId));
      expect(room.notify).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps them from being erased while they still have it", async () => {
    const { dan } = await reservedStory();
    const danId = await userId(dan);

    const erased = await eraseUser(testEnv.env.DB, {
      userId: danId,
      now: T0,
      deletedClerkUser: null,
    });

    expect(erased).toBe(false);
  });

  describe("when two users merge", () => {
    it("goes with the device's user to the account", async () => {
      const laptop = await account("user_moves");
      const { ana, dan, storyId } = await reservedStory();
      const before = await stored(storyId);
      room.refresh.mockClear();

      await signIn(dan, "user_moves");

      const after = await stored(storyId);
      expect(after.state).toEqual({
        ...before.state,
        turnVersion: before.state.turnVersion + 1,
      });
      expect(room.refresh).toHaveBeenCalledWith({ version: after.state.turnVersion });
      expect((await sendWriting(laptop, storyId)).status).toBe(204);
      expect((await readStory(ana, storyId)).turn.reservedTurn?.endsAt).toBe(T0 + RESERVED_TURN_MS);
    });

    it("is given up when the device reserved it in the account's story", async () => {
      const { ben, benId, dan, storyId } = await reservedStory(await account("user_device_holds"));

      await signIn(dan, "user_device_holds");

      expect(await turnAndReserver(ben, storyId)).toMatchObject(ordinaryTurnOf(benId));
    });

    it("is given up when the account reserved it in the device's story", async () => {
      const laptop = await account("user_account_holds");
      const phone = newBrowser();
      const { ben, benId, storyId } = await reservedStory(phone, laptop);

      await signIn(phone, "user_account_holds");

      expect(await turnAndReserver(ben, storyId)).toMatchObject(ordinaryTurnOf(benId));
      expect((await readStory(laptop, storyId)).participants).toHaveLength(2);
    });

    it("is given up when the other wrote last there, even after leaving", async () => {
      const laptop = await account("user_wrote_last");
      const phone = newBrowser();
      const storyId = await createStory(phone, nameInTest("Ana"));
      await phone.steps.leave(storyId);
      expect((await sendWriting(laptop, storyId)).status).toBe(204);

      await signIn(phone, "user_wrote_last");

      const { state, story } = await stored(storyId);
      expect([state.reservation, story.reservedUserId]).toEqual([null, null]);
    });

    it("is given up by a second try when it appears just before the merge", async () => {
      const laptop = await account("user_second_try");
      const storyId = await createStory(laptop, nameInTest("Ana"));
      const phone = newBrowser();
      expect((await phone.put("/api/users/me", {})).status).toBe(204);
      phone.sessionToken = await signSessionToken("user_second_try", ORIGIN);
      const db = testEnv.env.DB;
      let merges = 0;
      const reservedMeanwhile = Object.assign({}, env, {
        DB: {
          prepare: (query: string) => db.prepare(query),
          batch: async <T>(statements: D1PreparedStatement[]) => {
            merges += 1;
            if (merges === 1) {
              phone.sessionToken = null;
              await sendWriting(phone, storyId);
            }

            return db.batch<T>(statements);
          },
        },
      });

      const response = await phone.put("/api/users/me/account", {}, { env: reservedMeanwhile });

      expect(response.status).toBe(204);
      expect((await stored(storyId)).story.reservedUserId).toBeNull();
      await expect(userId(phone)).rejects.toThrow("names no user");
    });

    it("stops the merge, which changes nothing, when it appears after the check", async () => {
      const { ana, dan, storyId } = await reservedStory();
      const device = await findUserById(testEnv.env.DB, await userId(dan));
      const before = await stored(storyId);

      expect(device && (await mergeUserInto(testEnv.env.DB, device, await userId(ana)))).toBeNull();

      expect(await stored(storyId)).toEqual(before);
      expect(await userId(dan)).toBe(device?.id);
    });
  });

  // A merge can move who wrote last. A write that loaded the story before it must not land.
  it("leaves no room for a write that loaded the story before a merge", async () => {
    const phone = newBrowser();
    const laptop = newBrowser();
    const storyId = await createStory(phone, nameInTest("Ana"));
    await phone.steps.leave(storyId);
    await joinStory(laptop, storyId, nameInTest("Ana again"));
    const { state } = await stored(storyId);
    const device = await findUserById(testEnv.env.DB, await userId(phone));

    const changed = device && (await mergeUserInto(testEnv.env.DB, device, await userId(laptop)));

    expect(changed).toEqual([{ id: storyId, turnVersion: state.turnVersion + 1 }]);
    const late = { ...state, turnVersion: state.turnVersion + 1 };
    expect(
      await saveTurn(testEnv.env.DB, { storyId, loadedVersion: state.turnVersion, next: late }),
    ).toBe(false);
  });
});

async function signIn(device: Browser, clerkUserId: string): Promise<void> {
  device.sessionToken = await signSessionToken(clerkUserId, ORIGIN);
  expect((await device.put("/api/users/me/account", {})).status).toBe(204);
}
