// A handover makes one device somebody else's. These tests ask, after each way of doing it, what
// every device and push address can still reach. Without them a stranger's link could open the
// stories or the account of whoever took it.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  createHandoverResponseSchema,
  meResponseSchema,
  myStoriesResponseSchema,
  previewHandoverResponseSchema,
  redeemHandoverResponseSchema,
} from "../../shared/api";
import { HANDOVER_LIFETIME_MS, type HandoverType } from "../../shared/handover";
import { isLinkedDevice } from "../db/handoverRepo";
import { findUserByBrowserTokenHash, findUserByClerkUserId } from "../db/userRepo";
import { hashBrowserToken, hashHandoverSecret } from "../http/cookies";
import { runDailyCleanup } from "../scheduled";
import {
  createBrowser,
  createPhone,
  createStory,
  createTestApp,
  joinStory,
  nameInTest,
  newDeviceToken,
  readError,
  T0,
  type Browser,
  type Clock,
} from "../testing/browser";
import { beforeWrite } from "../testing/gatedDb";
import { putPushSubscription } from "../testing/pushSubscriptions";
import { signSessionToken } from "../testing/sessionToken";
import { putStoreAppPushToken } from "../testing/storeAppPushTokens";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { displayNameInput } from "../testing/users";

const ORIGIN = "http://localhost";
const ACCOUNT = "/api/users/me/account";
const TYPES = ["app_started", "page_started", "typed"] as const;
// The two that a stranger can make and send.
const UNPROVEN_TYPES = ["page_started", "typed"] as const;

interface Handover {
  secret: string;
  appSecret?: string;
}

interface HandoverOptions {
  storyId?: string;
  unsentPassage?: string;
}

describe("handovers", () => {
  let testEnv: TestEnv;
  let env: Env;
  let storyCount = 0;
  let people = 0;
  const clerkDeletions: string[] = [];
  const clock: Clock = { now: T0 };
  const app = createTestApp(
    clock,
    () => {
      storyCount += 1;
      return `h${String(storyCount).padStart(4, "0")}`;
    },
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    (clerkUserId) => {
      clerkDeletions.push(clerkUserId);
      return Promise.resolve(true);
    },
  );

  beforeAll(async () => {
    testEnv = await createTestEnv();
    env = withDb(testEnv.env, testEnv.env.DB);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await testEnv.dispose();
  });

  const browser = () => createBrowser(app, env, ORIGIN);
  const phone = () => createPhone(app, env);
  const newClerkUserId = () => {
    people += 1;
    return `user_handover_${String(people)}`;
  };

  async function signIn(device: Browser, clerkUserId = newClerkUserId()): Promise<string> {
    device.sessionToken = await signSessionToken(clerkUserId, ORIGIN);
    expect((await device.put(ACCOUNT, {})).status).toBe(204);

    return clerkUserId;
  }

  async function rows(sql: string, ...values: (string | number)[]): Promise<unknown[]> {
    const result = await testEnv.env.DB.prepare(sql)
      .bind(...values)
      .all();

    return result.results;
  }

  const suspend = (userId: string) =>
    testEnv.env.DB.prepare("UPDATE users SET suspended_at = 1 WHERE id = ?").bind(userId).run();

  /** A browser with one story of its own, the way a handover finds it. */
  async function writer(name: string) {
    const device = browser();
    const storyId = await createStory(device, nameInTest(name), `${name}'s opening.`);

    return { device, storyId };
  }

  async function userOf(device: Browser) {
    const token = device.deviceToken ?? device.cookies.get("andthen_bt") ?? "";

    return findUserByBrowserTokenHash(testEnv.env.DB, await hashBrowserToken(token));
  }

  let addresses = 0;

  /** Turns notifications on for a device. Returns its address. */
  async function notify(device: Browser): Promise<string> {
    addresses += 1;
    const name = `handover-${String(addresses)}`;
    const address =
      device.deviceToken === null
        ? `https://fcm.googleapis.com/${name}`
        : `ExponentPushToken[${name}]`;
    const response =
      device.deviceToken === null
        ? await putPushSubscription(device, {
            endpoint: address,
            keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
          })
        : await putStoreAppPushToken(device, { token: address });
    expect(response.status).toBe(204);

    return address;
  }

  /** Whether a push to anybody goes to this address. */
  async function isNotified(address: string): Promise<boolean> {
    const found = await rows(
      `SELECT endpoint AS address FROM push_subscriptions WHERE endpoint = ?1
       UNION SELECT token FROM store_app_push_tokens WHERE token = ?1`,
      address,
    );

    return found.length > 0;
  }

  describe("into an app that has nothing", () => {
    it.each(TYPES)("makes it the browser's user, and keeps the browser (%s)", async (type) => {
      const ben = await writer("Ben");
      const benAddress = await notify(ben.device);
      const fresh = phone();
      const handover = await make(ben.device, type, {
        storyId: ben.storyId,
        unsentPassage: "And then it",
      });
      const benId = (await userOf(ben.device))?.id;

      expect(await preview(fresh, handover)).toEqual({
        displayName: nameInTest("Ben"),
        storyId: ben.storyId,
        opening: "Ben's opening.",
        openingAuthorId: benId,
        storyCount: 1,
        needsMerge: false,
      });
      expect(await userOf(fresh)).toBeNull();
      expect((await me(ben.device)).movedToApp).toBe(false);

      const first = await redeemed(fresh, handover);

      expect(first).toEqual({
        storyId: ben.storyId,
        unsentPassage: "And then it",
        canUndo: true,
      });
      expect((await userOf(fresh))?.id).toBe(benId);
      expect([await reaches(fresh), await reaches(ben.device)]).toEqual([
        [ben.storyId],
        [ben.storyId],
      ]);
      expect(await isNotified(benAddress)).toBe(true);
      expect((await me(ben.device)).movedToApp).toBe(true);

      // The answer was lost: this app gets it again, and no other app gets any.
      expect(await redeemed(fresh, handover)).toEqual(first);
      expect((await preview(fresh, handover)).needsMerge).toBe(false);
      const other = phone();
      expect(await refusal(await redeem(other, handover, true))).toEqual([410, "handover_invalid"]);
      expect(await refusal(await other.post("/api/handovers/preview", handover))).toEqual([
        410,
        "handover_invalid",
      ]);
      expect(await userOf(other)).toBeNull();
    });

    // An app's user can exist and have nothing, as after it accepted the terms of service.
    it.each(TYPES)("folds in a user of its own that has nothing (%s)", async (type) => {
      const ben = await writer("Ben");
      const app1 = phone();
      await app1.steps.acceptTerms();
      const address = await notify(app1);
      const emptyUser = (await userOf(app1))?.id ?? "";

      const answer = await move(ben.device, app1, type);

      expect(answer.canUndo).toBe(true);
      expect((await userOf(app1))?.id).toBe((await userOf(ben.device))?.id);
      expect(await rows("SELECT id FROM users WHERE id = ?", emptyUser)).toEqual([]);
      expect(await isNotified(address)).toBe(true);

      expect((await app1.delete("/api/users/me/device-token")).status).toBe(204);

      expect([await userOf(app1), await reaches(app1)]).toEqual([null, []]);
      expect(await reaches(ben.device)).toEqual([ben.storyId]);
      expect((await me(ben.device)).movedToApp).toBe(false);
      expect(await refusal(await app1.delete("/api/users/me/device-token"))).toEqual([
        404,
        "not_found",
      ]);
    });

    it("stops the other devices of an empty user, and the addresses that may be theirs", async () => {
      const ben = await writer("Ben");
      const empty = browser();
      await empty.steps.acceptTerms();
      const app1 = phone();
      await move(empty, app1, "page_started");
      const emptyAddress = await notify(empty);

      await move(ben.device, app1, "app_started");

      expect(await reaches(app1)).toEqual([ben.storyId]);
      expect([await userOf(empty), await isNotified(emptyAddress)]).toEqual([null, false]);
    });

    // Its answer holds the words the browser sent, which are not this app's once it has been stopped.
    it("does not answer again for an app that has been stopped since", async () => {
      const ben = await writer("Ben");
      const app1 = phone();
      const handover = await make(ben.device, "page_started");
      await redeemed(app1, handover);
      await signIn(ben.device);

      expect(await refusal(await redeem(app1, handover))).toEqual([410, "handover_invalid"]);
    });

    it("forgets a handover once it is undone", async () => {
      const ben = await writer("Ben");
      const app1 = phone();
      const handover = await make(ben.device, "page_started");
      await redeemed(app1, handover);
      await app1.delete("/api/users/me/device-token");

      expect(await refusal(await redeem(app1, handover))).toEqual([410, "handover_invalid"]);
      expect(await userOf(app1)).toBeNull();
    });
  });

  describe("into an app with stories or an account", () => {
    // Three states of the app, each with the devices that are its person's already.
    const apps = ["stories", "an account", "an account with no user"] as const;

    async function appWith(state: (typeof apps)[number]) {
      const own = phone();
      if (state === "an account with no user") {
        own.sessionToken = await signSessionToken(newClerkUserId(), ORIGIN);
        return { own, storyIds: [] };
      }
      const storyId = await createStory(own, nameInTest("Vic"), "Vic's opening.");
      if (state === "an account") {
        await signIn(own);
      }

      return { own, storyIds: [storyId] };
    }

    it.each(apps.flatMap((state) => TYPES.map((type) => ({ state, type }))))(
      "asks first, then puts the two together: $state, $type",
      async ({ state, type }) => {
        const ben = await writer("Ben");
        const { own, storyIds } = await appWith(state);
        const browserAddress = await notify(ben.device);
        const ownAddresses = state === "an account with no user" ? [] : [await notify(own)];
        const handover = await make(ben.device, type, {
          storyId: ben.storyId,
          unsentPassage: "Kept words",
        });
        const benId = (await userOf(ben.device))?.id ?? "";

        expect((await preview(own, handover)).needsMerge).toBe(true);
        expect(await refusal(await redeem(own, handover))).toEqual([409, "handover_needs_merge"]);
        expect(await refusal(await redeem(own, handover, false))).toEqual([
          409,
          "handover_needs_merge",
        ]);
        expect(await reaches(own)).toEqual(storyIds);
        expect(await reaches(ben.device)).toEqual([ben.storyId]);

        const first = await redeemed(own, handover, true);

        expect(first).toEqual({
          storyId: ben.storyId,
          unsentPassage: "Kept words",
          canUndo: false,
        });
        const together = [...storyIds, ben.storyId].toSorted();
        expect(await reaches(own)).toEqual(together);
        expect(await rows("SELECT id FROM users WHERE id = ?", benId)).toEqual([]);
        expect(await Promise.all(ownAddresses.map(isNotified))).toEqual(
          ownAddresses.map(() => true),
        );
        // Only the way that proves the two belong together leaves the browser signed in as them.
        const isProven = type === "app_started";
        expect(await reaches(ben.device)).toEqual(isProven ? together : []);
        expect((await userOf(ben.device)) !== null).toBe(isProven);
        expect(await isNotified(browserAddress)).toBe(isProven);
        expect((await me(ben.device)).movedToApp).toBe(isProven);

        expect(await redeemed(own, handover, true)).toEqual(first);
        expect(await refusal(await redeem(phone(), handover, true))).toEqual([
          410,
          "handover_invalid",
        ]);
      },
    );

    it("leaves a story both write in as one writer", async () => {
      const ben = await writer("Ben");
      const own = phone();
      await joinStory(own, ben.storyId, nameInTest("Vic"));

      await move(ben.device, own, "page_started");

      expect(
        await rows(
          "SELECT COUNT(*) AS writers FROM participants WHERE story_id = ? AND left_at IS NULL",
          ben.storyId,
        ),
      ).toEqual([{ writers: 1 }]);
      expect(await reaches(own)).toEqual([ben.storyId]);
    });

    // A handover that is refused must not have taken anyone out of a story on the way.
    it("takes nobody out of a shared story without the yes", async () => {
      const ben = await writer("Ben");
      const own = phone();
      await joinStory(own, ben.storyId, nameInTest("Vic"));
      const handover = await make(ben.device, "page_started");

      await redeem(own, handover);

      expect(await reaches(ben.device)).toEqual([ben.storyId]);
      expect(await reaches(own)).toEqual([ben.storyId]);
    });

    it.each(TYPES)(
      "moves an app again that has moved before, and its devices (%s)",
      async (type) => {
        const ben = await writer("Ben");
        const app1 = phone();
        await move(ben.device, app1, "page_started");
        const ada = await writer("Ada");

        await move(ada.device, app1, type);

        const together = [ben.storyId, ada.storyId].toSorted();
        expect(await reaches(app1)).toEqual(together);
        // Ben's browser came by a link, which is not trusted to reach Ada's stories.
        expect(await reaches(ben.device)).toEqual([]);
        expect(await reaches(ada.device)).toEqual(type === "app_started" ? together : []);
        // The app's own token is the user's first now, so a third move still has one to keep.
        const cal = await writer("Cal");
        await move(cal.device, app1, type);
        expect(await reaches(app1)).toEqual([...together, cal.storyId].toSorted());
      },
    );

    it("keeps the app's other devices while every link of theirs is proven", async () => {
      const ben = await writer("Ben");
      const app1 = phone();
      await move(ben.device, app1, "app_started");
      const benAddress = await notify(ben.device);
      const ada = await writer("Ada");

      await move(ada.device, app1, "page_started");

      const together = [ben.storyId, ada.storyId].toSorted();
      expect([await reaches(app1), await reaches(ben.device)]).toEqual([together, together]);
      expect(await reaches(ada.device)).toEqual([]);
      expect(await isNotified(benAddress)).toBe(true);
    });

    it("keeps a browser's other proven devices when the app asked", async () => {
      const ben = await writer("Ben");
      const tablet = phone();
      await move(ben.device, tablet, "app_started");
      const own = phone();
      const ownStory = await createStory(own, nameInTest("Ben"));

      await move(ben.device, own, "app_started");

      const together = [ben.storyId, ownStory].toSorted();
      expect(await Promise.all([ben.device, tablet, own].map(reaches))).toEqual([
        together,
        together,
        together,
      ]);
    });

    it("keeps only the browser that took part when its user has an unproven link", async () => {
      const ben = await writer("Ben");
      const stranger = phone();
      await move(ben.device, stranger, "typed");
      const strangerAddress = await notify(stranger);
      const own = phone();
      const ownStory = await createStory(own, nameInTest("Ben"));

      await move(ben.device, own, "app_started");

      const together = [ben.storyId, ownStory].toSorted();
      expect([await reaches(ben.device), await reaches(own)]).toEqual([together, together]);
      expect([await userOf(stranger), await isNotified(strangerAddress)]).toEqual([null, false]);
    });

    it("changes nothing when the app is the browser's user already", async () => {
      const ben = await writer("Ben");
      const app1 = phone();
      await move(ben.device, app1, "page_started");
      const handover = await make(ben.device, "app_started", { storyId: ben.storyId });

      expect((await preview(app1, handover)).needsMerge).toBe(false);
      expect(await redeemed(app1, handover)).toEqual({ storyId: ben.storyId, canUndo: true });

      // The second handover vouches for nothing about the devices that were there before it.
      await signIn(app1);
      expect(await reaches(ben.device)).toEqual([]);
    });
  });

  describe("a stranger's link", () => {
    // A new app takes Mallory's link and is his "Ben" from then on. He also keeps a handover that he
    // made meanwhile, and has his phone's push address on the user.
    async function taken(type: (typeof UNPROVEN_TYPES)[number]) {
      const mallory = await writer("Ben");
      const victim = phone();
      await move(mallory.device, victim, type);
      const address = await notify(mallory.device);
      const kept = [
        await make(mallory.device, "page_started"),
        await make(mallory.device, "typed"),
        await make(mallory.device, "app_started"),
      ];

      return { mallory: mallory.device, victim, address, kept };
    }

    async function expectShutOut(
      { mallory, address, kept }: Awaited<ReturnType<typeof taken>>,
      storyId: string,
    ) {
      expect((await mallory.get(`/api/stories/${storyId}`)).status).toBe(403);
      expect(await reaches(mallory)).toEqual([]);
      expect(await userOf(mallory)).toBeNull();
      expect(await isNotified(address)).toBe(false);
      for (const handover of kept) {
        expect((await redeem(phone(), handover, true)).status).toBe(410);
      }
      // What he sends next makes him somebody new, and his delete reaches nobody else.
      expect((await mallory.delete("/api/users/me")).status).toBe(404);
      await mallory.steps.acceptTerms();
      expect(await reaches(mallory)).toEqual([]);
    }

    it.each(UNPROVEN_TYPES)(
      "loses its maker once the victim signs in, to a new account (%s)",
      async (type) => {
        const attack = await taken(type);
        const clerkUserId = await signIn(attack.victim);
        const storyId = await createStory(attack.victim, nameInTest("Vic"));

        await expectShutOut(attack, storyId);
        expect(await reaches(attack.victim)).toContain(storyId);
        expect(await findUserByClerkUserId(testEnv.env.DB, clerkUserId)).not.toBeNull();
      },
    );

    it.each(UNPROVEN_TYPES)(
      "loses its maker once the victim signs in, to an account they had (%s)",
      async (type) => {
        const laptop = browser();
        const clerkUserId = await signIn(laptop);
        const storyId = await createStory(laptop, nameInTest("Vic"));
        const attack = await taken(type);

        await signIn(attack.victim, clerkUserId);

        await expectShutOut(attack, storyId);
        expect(await reaches(attack.victim)).toContain(storyId);
        expect(await reaches(laptop)).toContain(storyId);
      },
    );

    it.each(UNPROVEN_TYPES.flatMap((first) => TYPES.map((second) => ({ first, second }))))(
      "loses its maker once the victim brings their own browser: $first, then $second",
      async ({ first, second }) => {
        const attack = await taken(first);
        const own = await writer("Vic");

        await move(own.device, attack.victim, second);

        await expectShutOut(attack, own.storyId);
        expect(await reaches(attack.victim)).toContain(own.storyId);
      },
    );

    // Mallory signs in first: what the two share becomes his account's, and the victim's app stops.
    it("is not a way into his account", async () => {
      const { mallory, victim } = await taken("page_started");
      await signIn(mallory);
      const his = await createStory(mallory, nameInTest("Mallory"));

      expect([await userOf(victim), await reaches(victim)]).toEqual([null, []]);
      expect((await victim.get(`/api/stories/${his}`)).status).toBe(403);
    });

    it("is not taken for a pass the app asked for", async () => {
      const mallory = await writer("Ben");
      const victim = phone();
      const sent = await make(mallory.device, "page_started");
      const asked = await make(mallory.device, "app_started");
      const invalid = [410, "handover_invalid"];

      // The app's own secret beside a pass that did not ask for it, or for another one.
      expect(await refusal(await redeem(victim, { ...sent, appSecret: newDeviceToken() }))).toEqual(
        invalid,
      );
      expect(
        await refusal(await redeem(victim, { ...asked, appSecret: newDeviceToken() })),
      ).toEqual(invalid);
      // A stolen pass without the secret shows nothing either.
      const stolen = { secret: asked.secret };
      expect(await refusal(await redeem(victim, stolen))).toEqual(invalid);
      expect(await refusal(await victim.post("/api/handovers/preview", stolen))).toEqual(invalid);
      // The secret alone is no way in.
      expect(await refusal(await redeem(victim, { secret: asked.appSecret ?? "" }))).toEqual(
        invalid,
      );
      expect(await userOf(victim)).toBeNull();
      expect((await redeem(victim, asked)).status).toBe(200);
    });
  });

  describe("signing in and out on a linked device", () => {
    it.each(["browser", "app"] as const)(
      "leaves the other device working after an app-started handover: the %s signs in",
      async (which) => {
        const ben = await writer("Ben");
        const app1 = phone();
        await move(ben.device, app1, "app_started");
        const [first, second] = which === "browser" ? [ben.device, app1] : [app1, ben.device];
        const clerkUserId = await signIn(first);
        const addressOfSecond = await notify(second);

        expect([await reaches(first), await reaches(second)]).toEqual([
          [ben.storyId],
          [ben.storyId],
        ]);

        // Then the second signs in as well, and out again. Nobody is left on it.
        await signIn(second, clerkUserId);
        expect(await reaches(second)).toEqual([ben.storyId]);
        expect(await reachesSignedOut(second)).toEqual([]);
        expect(await reachesSignedOut(first)).toEqual([]);
        expect(await reaches(first)).toEqual([ben.storyId]);
        expect(await isNotified(addressOfSecond)).toBe(true);
      },
    );

    it("keeps the other device in an account that had a user already", async () => {
      const laptop = browser();
      const clerkUserId = await signIn(laptop);
      const storyId = await createStory(laptop, nameInTest("Ben"));
      const ben = await writer("Ben");
      const app1 = phone();
      await move(ben.device, app1, "app_started");
      const address = await notify(ben.device);

      await signIn(app1, clerkUserId);

      const together = [storyId, ben.storyId].toSorted();
      expect([await reaches(app1), await reaches(ben.device)]).toEqual([together, together]);
      expect(await reachesSignedOut(app1)).toEqual([]);
      expect(await isNotified(address)).toBe(true);
      expect((await me(ben.device)).movedToApp).toBe(true);
    });

    it.each(["browser", "app"] as const)(
      "stops the other device after a link: the %s signs in",
      async (which) => {
        const ben = await writer("Ben");
        const app1 = phone();
        await move(ben.device, app1, "page_started");
        const [first, second] = which === "browser" ? [ben.device, app1] : [app1, ben.device];
        const address = await notify(second);

        await signIn(first);

        expect(await reaches(first)).toEqual([ben.storyId]);
        expect([await userOf(second), await isNotified(address)]).toEqual([null, false]);
      },
    );

    // The browser names Ada's account; someone else signs in there, to a new account or an old one.
    it.each(["new", "known"] as const)(
      "never puts two accounts together: a %s one",
      async (state) => {
        const ada = await writer("Ada");
        const app1 = phone();
        await move(ada.device, app1, "app_started");
        const adaClerkId = await signIn(app1);
        const abeClerkId = newClerkUserId();
        const abeLaptop = browser();
        const abeStories: string[] = [];
        if (state === "known") {
          await signIn(abeLaptop, abeClerkId);
          abeStories.push(await createStory(abeLaptop, nameInTest("Abe")));
        }

        await signIn(ada.device, abeClerkId);

        expect(await reaches(ada.device)).toEqual(abeStories);
        expect(await reaches(app1)).toEqual([ada.storyId]);
        expect(await reachesSignedOut(ada.device)).toEqual([]);
        expect(await findUserByClerkUserId(testEnv.env.DB, adaClerkId)).not.toBeNull();
      },
    );

    it.each(["the same account", "two new accounts", "a new account and one with stories"])(
      "settles two devices that sign in at once to %s, and takes nobody out of a story",
      async (accounts) => {
        const ben = await writer("Ben");
        const app1 = phone();
        await move(ben.device, app1, "app_started");
        const clerkUserId = newClerkUserId();
        const isSame = accounts === "the same account";
        const other = isSame ? clerkUserId : newClerkUserId();
        const known: string[] = [];
        if (accounts === "a new account and one with stories") {
          const laptop = browser();
          await signIn(laptop, clerkUserId);
          known.push(await createStory(laptop, nameInTest("Abe")));
        }
        ben.device.sessionToken = await signSessionToken(clerkUserId, ORIGIN);
        app1.sessionToken = await signSessionToken(other, ORIGIN);

        // The app signs in once the browser's request has read who it is.
        const raced = withDb(
          env,
          beforeWrite(testEnv.env.DB, () => app1.put(ACCOUNT, {}), { loads: 0 }),
        );
        const response = await ben.device.put(ACCOUNT, {}, { env: raced });

        expect(response.status).toBe(204);
        expect(await reaches(app1)).toEqual([ben.storyId]);
        expect(await reaches(ben.device)).toEqual(isSame ? [ben.storyId] : known);
        expect([await reachesSignedOut(app1), await reachesSignedOut(ben.device)]).toEqual([
          [],
          [],
        ]);
      },
    );

    // What 1.0.0 does today must not change: one device signs in and its alerts stay.
    it("keeps the notifications of a person with one device", async () => {
      const app1 = phone();
      await createStory(app1, nameInTest("Ben"));
      const address = await notify(app1);

      await signIn(app1);

      expect(await isNotified(address)).toBe(true);
    });
  });

  describe("deleting from a linked device", () => {
    it("needs the session of its account, and then deletes the account too", async () => {
      const ada = await writer("Ada");
      const app1 = phone();
      await move(ada.device, app1, "app_started");
      const clerkUserId = await signIn(app1);

      const without = await ada.device.delete("/api/users/me");
      expect(without.headers.get("WWW-Authenticate")).toBe("Bearer");
      expect(await refusal(without)).toEqual([401, "invalid_session_token"]);

      ada.device.sessionToken = await signSessionToken(newClerkUserId(), ORIGIN);
      const other = await ada.device.delete("/api/users/me");
      expect(other.headers.get("WWW-Authenticate")).toBe('Bearer error="invalid_token"');
      expect(await refusal(other)).toEqual([401, "invalid_session_token"]);
      expect(await reaches(app1)).toEqual([ada.storyId]);
      expect(clerkDeletions).not.toContain(clerkUserId);

      ada.device.sessionToken = await signSessionToken(clerkUserId, ORIGIN);
      expect((await ada.device.delete("/api/users/me")).status).toBe(204);
      expect(clerkDeletions.filter((id) => id === clerkUserId)).toHaveLength(1);
      expect(await reachesSignedOut(app1)).toEqual([]);
    });

    it("erases every device and handover of someone with no account", async () => {
      const ben = await writer("Ben");
      const app1 = phone();
      await move(ben.device, app1, "app_started", {
        storyId: ben.storyId,
        unsentPassage: "Gone words",
      });
      const userId = (await userOf(app1))?.id ?? "";
      const kept = await make(ben.device, "typed", {
        storyId: ben.storyId,
        unsentPassage: "More words",
      });

      expect((await app1.delete("/api/users/me")).status).toBe(204);

      expect(await userOf(ben.device)).toBeNull();
      expect(await rows("SELECT 1 FROM device_tokens WHERE user_id = ?", userId)).toEqual([]);
      expect(await rows("SELECT 1 FROM handovers WHERE user_id = ?", userId)).toEqual([]);
      expect(await rows("SELECT moved_to_app_at AS at FROM users WHERE id = ?", userId)).toEqual([
        { at: null },
      ]);
      expect((await redeem(phone(), kept)).status).toBe(410);
    });

    // The other device signs in after this one was read, so the account would be left behind.
    it("empties nobody whose other device has just signed in", async () => {
      const ben = browser();
      await ben.steps.acceptTerms();
      const app1 = phone();
      await move(ben, app1, "app_started");
      const raced = withDb(
        env,
        beforeWrite(testEnv.env.DB, () => signIn(app1), { loads: 0 }),
      );

      const response = await ben.delete("/api/users/me", undefined, { env: raced });

      expect(await refusal(response)).toEqual([401, "invalid_session_token"]);
      expect((await me(app1)).missingLegalDocumentAcceptances).toEqual([]);
    });
  });

  describe("a suspended user", () => {
    it("can't make a handover, and one made before is worth nothing", async () => {
      const mallory = await writer("Ben");
      const before = await make(mallory.device, "page_started");
      const victim = phone();
      await createStory(victim, nameInTest("Vic"));
      await suspend((await userOf(mallory.device))?.id ?? "");

      expect(
        await refusal(await mallory.device.post("/api/handovers", { type: "page_started" })),
      ).toEqual([403, "user_suspended"]);
      for (const app1 of [victim, phone()]) {
        expect(await refusal(await redeem(app1, before, true))).toEqual([410, "handover_invalid"]);
      }
      expect((await userOf(victim))?.suspendedAt).toBeNull();
    });

    it("suspends nobody else when it is suspended between the check and the merge", async () => {
      const mallory = await writer("Ben");
      const malloryId = (await userOf(mallory.device))?.id ?? "";
      const handover = await make(mallory.device, "page_started");
      const victim = phone();
      const storyId = await createStory(victim, nameInTest("Vic"));
      const late = withDb(
        env,
        beforeWrite(testEnv.env.DB, () => suspend(malloryId), { loads: 0 }),
      );

      expect(await refusal(await redeem(victim, handover, true, late))).toEqual([
        410,
        "handover_invalid",
      ]);
      expect((await userOf(victim))?.suspendedAt).toBeNull();
      expect(await reaches(victim)).toEqual([storyId]);
    });

    it("can't use one in an app", async () => {
      const ben = await writer("Ben");
      const app1 = phone();
      await createStory(app1, nameInTest("Mallory"));
      await suspend((await userOf(app1))?.id ?? "");
      const handover = await make(ben.device, "typed");

      expect(await refusal(await redeem(app1, handover, true))).toEqual([403, "user_suspended"]);
      expect((await userOf(ben.device))?.suspendedAt).toBeNull();
      expect((await redeem(phone(), handover)).status).toBe(200);
    });
  });

  describe("making one", () => {
    it("answers a code for a person to type, and keeps a code and a button working together", async () => {
      const ben = await writer("Ben");
      const first = await make(ben.device, "typed");
      const button = await make(ben.device, "page_started");
      const code = await make(ben.device, "typed");

      expect(code.secret).toMatch(/^[2-9A-HJKMNP-Z]{6}$/);
      expect((await redeem(phone(), first)).status).toBe(410);
      const typed = `${code.secret.slice(0, 3).toLowerCase()}-${code.secret.slice(3)}`;
      expect((await redeem(phone(), { secret: typed })).status).toBe(200);
      expect((await redeem(phone(), button)).status).toBe(200);
      expect((await redeem(phone(), { secret: "K7M" })).status).toBe(410);
    });

    it("tries another code when one is taken", async () => {
      const ben = await writer("Ben");
      const ada = await writer("Ada");
      const { secret } = await make(ada.device, "typed");
      const random = vi.spyOn(crypto, "getRandomValues");
      random.mockImplementationOnce((bytes) => {
        if (bytes instanceof Uint8Array) {
          bytes.set(
            Array.from(secret, (character) => "23456789ABCDEFGHJKMNPQRSTUVWXYZ".indexOf(character)),
          );
        }
        return bytes;
      });

      const another = await make(ben.device, "typed");

      expect(random.mock.calls.length).toBeGreaterThan(1);
      random.mockRestore();
      expect(another.secret).not.toBe(secret);
      expect((await preview(phone(), { secret })).displayName).toBe(nameInTest("Ada"));
    });

    it("refuses someone with an account, somebody new, and a bad request", async () => {
      const ada = await writer("Ada");
      const app1 = phone();
      await move(ada.device, app1, "app_started");
      await signIn(app1);
      const body = { type: "page_started" };

      expect(await refusal(await ada.device.post("/api/handovers", body))).toEqual([
        409,
        "handover_needs_sign_in",
      ]);
      expect(await refusal(await app1.post("/api/handovers", body))).toEqual([
        409,
        "handover_needs_sign_in",
      ]);
      const nobody = browser();
      const answer = await nobody.post("/api/handovers", body);
      expect(answer.headers.getSetCookie()).toEqual([]);
      expect(await refusal(answer)).toEqual([404, "not_found"]);

      const ben = await writer("Ben");
      const unknownStory = { type: "typed", storyId: "zzzzz" };
      expect((await ben.device.post("/api/handovers", unknownStory)).status).toBe(404);
      for (const bad of [
        { type: "app_started" },
        { type: "typed", challenge: newDeviceToken() },
        { type: "typed", unsentPassage: "No story" },
      ]) {
        expect((await ben.device.post("/api/handovers", bad)).status).toBe(400);
      }
      expect(
        (await ben.device.post("/api/handovers", body, { origin: "https://elsewhere.test" }))
          .status,
      ).toBe(403);
    });

    // The browser stops being anyone's while its request for a handover is under way.
    it.each(["signs in", "brings in its own browser"])(
      "makes none for a browser that has just been stopped, as the app %s",
      async (how) => {
        const ben = await writer("Ben");
        const app1 = phone();
        await move(ben.device, app1, "page_started");
        const own = await writer("Vic");
        const raced = withDb(
          env,
          beforeWrite(
            testEnv.env.DB,
            () => (how === "signs in" ? signIn(app1) : move(own.device, app1, "app_started")),
            { loads: 0 },
          ),
        );

        const response = await ben.device.post("/api/handovers", { type: "typed" }, { env: raced });

        expect(await refusal(response)).toEqual([404, "not_found"]);
      },
    );
  });

  describe("using one", () => {
    it("lets one of two apps that use it at once have it", async () => {
      const ben = await writer("Ben");
      const handover = await make(ben.device, "page_started");
      const first = phone();
      const second = phone();
      const raced = withDb(
        env,
        beforeWrite(testEnv.env.DB, () => redeem(second, handover), { loads: 0 }),
      );

      const response = await redeem(first, handover, undefined, raced);

      expect(await refusal(response)).toEqual([410, "handover_invalid"]);
      expect([await reaches(first), await reaches(second)]).toEqual([[], [ben.storyId]]);
    });

    it.each(TYPES)("works until its time is up, to the millisecond (%s)", async (type) => {
      const ben = await writer("Ben");
      const madeAt = clock.now;
      const late = await make(ben.device, type);
      clock.now = madeAt + HANDOVER_LIFETIME_MS[type];

      expect(await refusal(await redeem(phone(), late))).toEqual([410, "handover_invalid"]);

      clock.now -= 1;
      expect((await redeem(phone(), late)).status).toBe(200);
      clock.now = madeAt;
    });

    it("asks after all when the app has become somebody else meanwhile", async () => {
      const ada = await writer("Ada");
      const ben = await writer("Ben");
      const app1 = phone();
      const handovers = [
        await make(ada.device, "page_started"),
        await make(ben.device, "page_started"),
      ] as const;
      const raced = withDb(
        env,
        beforeWrite(testEnv.env.DB, () => redeem(app1, handovers[0]), { loads: 0 }),
      );

      expect(await refusal(await redeem(app1, handovers[1], undefined, raced))).toEqual([
        409,
        "handover_needs_merge",
      ]);
      expect(await reaches(app1)).toEqual([ada.storyId]);
    });

    it("answers again for the app that used it, and no other of the same person's", async () => {
      const ben = await writer("Ben");
      const tablet = phone();
      await move(ben.device, tablet, "app_started");
      const handover = await make(ben.device, "page_started");
      await redeemed(phone(), handover);

      expect(await refusal(await redeem(tablet, handover))).toEqual([410, "handover_invalid"]);
    });

    it("is for a store app, which names itself in a header", async () => {
      const ben = await writer("Ben");
      const handover = await make(ben.device, "page_started");
      const other = browser();
      await other.steps.acceptTerms();

      expect(await refusal(await redeem(other, handover))).toEqual([400, "bad_request"]);
      expect((await other.post("/api/handovers/preview", handover)).status).toBe(400);
      expect((await other.delete("/api/users/me/device-token")).status).toBe(400);
    });

    // An older Worker can be serving while this one starts. Its sign-in leaves handovers alone.
    it.each(["no user", "an empty user", "stories"])(
      "is refused once its maker has an account by another way, for an app with %s",
      async (state) => {
        const ben = await writer("Ben");
        const benId = (await userOf(ben.device))?.id ?? "";
        const app1 = phone();
        const own = state === "stories" ? [await createStory(app1, nameInTest("Vic"))] : [];
        if (state === "an empty user") {
          await app1.steps.acceptTerms();
        }
        const handover = await make(ben.device, "app_started");
        const raced = withDb(
          env,
          beforeWrite(
            testEnv.env.DB,
            () =>
              testEnv.env.DB.prepare("UPDATE users SET clerk_user_id = ? WHERE id = ?")
                .bind(newClerkUserId(), benId)
                .run(),
            { loads: 0 },
          ),
        );

        expect(await refusal(await redeem(app1, handover, true, raced))).toEqual([
          410,
          "handover_invalid",
        ]);
        expect(await reaches(app1)).toEqual(own);
      },
    );

    // The app shared an empty user with somebody else's browser, and stops being them meanwhile.
    it("leaves alone an empty user that is no longer the app's", async () => {
      const other = browser();
      await other.steps.acceptTerms();
      const otherId = (await userOf(other))?.id;
      const app1 = phone();
      await move(other, app1, "app_started");
      const ben = await writer("Ben");
      const handover = await make(ben.device, "page_started");
      const raced = withDb(
        env,
        beforeWrite(testEnv.env.DB, () => app1.delete("/api/users/me/device-token"), { loads: 0 }),
      );

      expect((await redeem(app1, handover, undefined, raced)).status).toBe(200);

      expect(await reaches(app1)).toEqual([ben.storyId]);
      expect((await userOf(other))?.id).toBe(otherId);
    });

    it("asks after all when the app joins a story between the question and the answer", async () => {
      const ben = await writer("Ben");
      const app1 = phone();
      await app1.steps.acceptTerms();
      // With a name already, or the new one alone would show that the user had changed.
      const { displayName, displayNameKey } = displayNameInput("Vic");
      await testEnv.env.DB.prepare(
        "UPDATE users SET display_name = ?, display_name_key = ? WHERE id = ?",
      )
        .bind(displayName, displayNameKey, (await userOf(app1))?.id ?? "")
        .run();
      const handover = await make(ben.device, "page_started");
      const raced = withDb(
        env,
        beforeWrite(testEnv.env.DB, () => createStory(app1, "Vic"), { loads: 0 }),
      );

      expect(await refusal(await redeem(app1, handover, undefined, raced))).toEqual([
        409,
        "handover_needs_merge",
      ]);
      expect(await reaches(ben.device)).toEqual([ben.storyId]);
    });

    // The app was linked to Mallory's user, who signs in while the app brings its own browser in. The
    // stories must not land in his account.
    it("merges into nobody the app has just stopped being", async () => {
      const mallory = await writer("Ben");
      const victim = phone();
      await move(mallory.device, victim, "page_started");
      const own = await writer("Vic");
      const handover = await make(own.device, "app_started");
      const raced = withDb(
        env,
        beforeWrite(testEnv.env.DB, () => signIn(mallory.device), { loads: 0 }),
      );

      expect((await redeem(victim, handover, true, raced)).status).toBe(200);

      expect(await reaches(mallory.device)).toEqual([mallory.storyId]);
      expect(await reaches(victim)).toEqual([own.storyId]);
    });

    it("links nobody twice when the app becomes someone meanwhile", async () => {
      const ben = await writer("Ben");
      const app1 = phone();
      const handover = await make(ben.device, "page_started");
      const raced = withDb(
        env,
        beforeWrite(testEnv.env.DB, () => app1.steps.acceptTerms(), { loads: 0 }),
      );

      expect((await redeem(app1, handover, undefined, raced)).status).toBe(200);

      const token = await hashBrowserToken(app1.deviceToken ?? "");
      expect(await rows("SELECT 1 FROM users WHERE browser_token_hash = ?", token)).toEqual([]);
      expect(await isLinkedDevice(testEnv.env.DB, token)).toBe(true);
      expect(await reaches(app1)).toEqual([ben.storyId]);
    });

    it("refuses the session of a deleted account", async () => {
      const ben = await writer("Ben");
      const app1 = phone();
      await signIn(app1);
      expect((await app1.delete("/api/users/me")).status).toBe(204);
      const handover = await make(ben.device, "page_started");

      expect(await refusal(await redeem(app1, handover, true))).toEqual([
        401,
        "invalid_session_token",
      ]);
      expect(await reaches(ben.device)).toEqual([ben.storyId]);
    });

    it("shows no removed opening, and the name of someone who only has a default one", async () => {
      const ada = await writer("Ada");
      const ben = await writer("Ben");
      await testEnv.env.DB.prepare("UPDATE passages SET removed_at = 1 WHERE story_id = ?")
        .bind(ada.storyId)
        .run();

      const shown = await preview(
        phone(),
        await make(ben.device, "typed", { storyId: ada.storyId }),
      );
      const bare = await preview(phone(), await make(ben.device, "page_started"));

      expect(shown).toMatchObject({
        displayName: nameInTest("Ben"),
        opening: "",
        openingRemoved: true,
      });
      expect(bare).toMatchObject({ storyId: null, opening: null, openingAuthorId: null });
    });
  });

  describe("the daily cleanup", () => {
    it("deletes what has expired and what an older Worker's deletion left behind", async () => {
      const ben = await writer("Ben");
      const gone = await writer("Gone");
      const app1 = phone();
      await move(gone.device, app1, "app_started");
      const goneId = (await userOf(app1))?.id ?? "";
      await make(gone.device, "typed");
      await make(ben.device, "page_started", { storyId: ben.storyId, unsentPassage: "Old words" });
      const benId = (await userOf(ben.device))?.id ?? "";
      // As an older Worker empties a user: it knows neither table.
      await testEnv.env.DB.prepare(
        "UPDATE users SET deleted_at = 1, browser_token_hash = NULL WHERE id = ?",
      )
        .bind(goneId)
        .run();
      const expiry = clock.now + HANDOVER_LIFETIME_MS.page_started;

      // The app is nobody at once, and can become someone new.
      expect(await userOf(app1)).toBeNull();
      await app1.steps.acceptTerms();
      expect((await userOf(app1))?.id).not.toBe(goneId);

      await runDailyCleanup(env, expiry - 1);
      expect(await rows("SELECT 1 FROM handovers WHERE user_id = ?", benId)).toHaveLength(1);
      expect(await rows("SELECT 1 FROM handovers WHERE user_id = ?", goneId)).toEqual([]);
      expect(await rows("SELECT 1 FROM device_tokens WHERE user_id = ?", goneId)).toEqual([]);

      await runDailyCleanup(env, expiry);
      expect(await rows("SELECT 1 FROM handovers WHERE user_id = ?", benId)).toEqual([]);
      expect(await reaches(ben.device)).toEqual([ben.storyId]);
    });
  });
});

async function make(
  from: Browser,
  type: HandoverType,
  options: HandoverOptions = {},
): Promise<Handover> {
  const appSecret = type === "app_started" ? newDeviceToken() : undefined;
  const response = await from.post("/api/handovers", {
    type,
    ...(appSecret !== undefined && { challenge: await hashHandoverSecret(appSecret) }),
    ...options,
  });
  expect(response.status).toBe(201);
  const { secret } = createHandoverResponseSchema.parse(await response.json());

  return { secret, ...(appSecret !== undefined && { appSecret }) };
}

function redeem(
  by: Browser,
  handover: Handover,
  mergeStories?: boolean,
  against?: Env,
): Promise<Response> {
  return by.post(
    "/api/handovers/redeem",
    { ...handover, ...(mergeStories !== undefined && { mergeStories }) },
    against === undefined ? {} : { env: against },
  );
}

async function preview(by: Browser, handover: Handover) {
  const response = await by.post("/api/handovers/preview", handover);
  expect(response.status).toBe(200);

  return previewHandoverResponseSchema.parse(await response.json());
}

async function refusal(response: Response): Promise<[number, string]> {
  return [response.status, await readError(response)];
}

/** The stories a device reaches as it is now, signed in or not. */
async function reaches(device: Browser): Promise<string[]> {
  const response = await device.get("/api/stories");
  const { stories } = myStoriesResponseSchema.parse(await response.json());

  return stories.map(({ id }) => id).toSorted();
}

async function me(device: Browser) {
  return meResponseSchema.parse(await (await device.get("/api/users/me")).json());
}

async function redeemed(by: Browser, handover: Handover, mergeStories?: boolean) {
  const response = await redeem(by, handover, mergeStories);
  expect(response.status).toBe(200);

  return redeemHandoverResponseSchema.parse(await response.json());
}

/** What is left to a device once its session is gone. */
async function reachesSignedOut(device: Browser): Promise<string[]> {
  const { sessionToken } = device;
  device.sessionToken = null;
  const reached = await reaches(device);
  device.sessionToken = sessionToken;

  return reached;
}

/** `from` hands itself over to `to` by `type`, with the yes to a merge. */
async function move(from: Browser, to: Browser, type: HandoverType, options?: HandoverOptions) {
  return redeemed(to, await make(from, type, options), true);
}

/** These bindings with another database, and a room that hears nothing. */
function withDb(base: Env, db: Pick<D1Database, "prepare" | "batch">): Env {
  // oxlint-disable-next-line typescript/no-unsafe-return -- a partial Env is the point
  return Object.assign(Object.create(null), base, {
    DB: db,
    STORY_ROOM: {
      getByName: () => ({ notify: () => Promise.resolve(), refresh: () => Promise.resolve() }),
    },
  });
}
