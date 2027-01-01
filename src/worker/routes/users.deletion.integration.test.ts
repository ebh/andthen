import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  meResponseSchema,
  myStoriesResponseSchema,
  notParticipantErrorBodySchema,
} from "../../shared/api";
import { currentVersion } from "../../shared/legalDocuments";
import { newStoryState } from "../../shared/turnOrder";
import { SUSPENSION_LEAVES_PER_REQUEST } from "../config";
import { isDeletedClerkUser } from "../db/deletionRepo";
import { createStory as createStoredStory } from "../db/storyRepo";
import { findUserByClerkUserId } from "../db/userRepo";
import type { ClerkUserDeleter } from "../http/clerkUsers";
import { hashClerkUserId } from "../http/cookies";
import { newId } from "../ids";
import { copyrightTermsLegalDocumentAcceptance } from "../stories/legalDocumentAcceptance";
import type { SuggestionProvider } from "../suggestions/provider";
import {
  accepting,
  COPYRIGHT_TERMS_VERSION,
  createBrowser,
  createPhone,
  createStory,
  createTestApp,
  giveSuggestionConsent,
  joinStory,
  nameInTest,
  readError,
  readStory,
  T0,
  type Browser,
  type Clock,
} from "../testing/browser";
import { beforeWrite } from "../testing/gatedDb";
import { createModerator } from "../testing/moderator";
import { signSessionToken } from "../testing/sessionToken";
import { createFakePushSender } from "../testing/fakePushSender";
import { putPushSubscription } from "../testing/pushSubscriptions";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { displayNameInput, userIdOf } from "../testing/users";

const ORIGIN = "http://localhost";
const ME = "/api/users/me";
const TERMS = {
  legalDocumentId: "terms-of-service",
  version: currentVersion("terms-of-service").version,
};

async function erase(browser: Browser): Promise<Response> {
  const response = await browser.delete(ME);
  await Promise.all(browser.backgroundWork);

  return response;
}

async function me(browser: Browser) {
  return meResponseSchema.parse(await (await browser.get(ME)).json());
}

describe("DELETE /api/users/me", () => {
  let testEnv: TestEnv;
  let env: Env;
  const clock: Clock = { now: T0 };
  const refreshed: string[] = [];
  const shownToModel: string[] = [];
  const clerkDeletions: string[] = [];
  let clerkAnswers = true;
  let storyCount = 0;
  const deleter: ClerkUserDeleter = (clerkUserId) => {
    clerkDeletions.push(clerkUserId);

    return Promise.resolve(clerkAnswers);
  };
  const provider: SuggestionProvider = {
    suggest: (storyText) => {
      shownToModel.push(storyText);

      return Promise.resolve({ ok: true, suggestions: ["One.", "Two.", "Three."] });
    },
  };
  const pushes = createFakePushSender();
  const appWith = (clerkUserDeleter: ClerkUserDeleter | null) =>
    createTestApp(
      clock,
      () => {
        storyCount += 1;

        return `d${String(storyCount).padStart(4, "0")}`;
      },
      provider,
      undefined,
      pushes,
      undefined,
      undefined,
      clerkUserDeleter,
    );
  const app = appWith(deleter);

  beforeAll(async () => {
    testEnv = await createTestEnv();
    env = Object.assign({}, testEnv.env, {
      STORY_ROOM: {
        getByName: (storyId: string) => ({
          notify: () => Promise.resolve(),
          refresh: () => {
            refreshed.push(storyId);

            return Promise.resolve();
          },
        }),
      },
    });
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  // The tests run in any order, so none may see what another recorded.
  beforeEach(() => {
    for (const recorded of [refreshed, shownToModel, clerkDeletions, pushes.sent]) {
      recorded.length = 0;
    }
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await testEnv.dispose();
  });

  const anonymous = (against: Env = env) => createBrowser(app, against, ORIGIN);

  async function signedIn(clerkUserId: string, browser = anonymous()): Promise<Browser> {
    browser.sessionToken = await signSessionToken(clerkUserId, ORIGIN);

    return browser;
  }

  async function rows(sql: string, ...values: string[]): Promise<unknown[]> {
    const result = await testEnv.env.DB.prepare(sql)
      .bind(...values)
      .all();

    return result.results;
  }

  // Stored without the route, which would take most of a test's time for this many.
  async function storeStories(userId: string, count: number): Promise<void> {
    const results = await Promise.all(
      Array.from({ length: count }, () => {
        const storyId = newId().slice(0, 5);

        return createStoredStory(testEnv.env.DB, {
          storyId,
          now: clock.now,
          state: newStoryState(),
          creator: { id: newId(), position: 0, userId },
          displayName: displayNameInput("Ana"),
          opening: { id: newId(), text: "Once upon a time." },
          legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance(
            userId,
            storyId,
            clock.now,
          ),
        });
      }),
    );
    expect(results).toEqual(results.map(() => "created"));
  }

  const userCount = async () => (await rows("SELECT id FROM users")).length;

  // Ana starts, Ben joins and takes the turn.
  async function story(ana: Browser = anonymous(), ben: Browser = anonymous()) {
    const storyId = await createStory(ana, nameInTest("Ana"), "Ana’s opening.");
    await joinStory(ben, storyId, nameInTest("Ben"));

    return { ana, ben, storyId };
  }

  it("takes an anonymous writer out, empties their words and passes the turn on", async () => {
    const { ana, ben, storyId } = await story();
    await ben.steps.write(storyId, "Ben’s words.");
    await ana.steps.write(storyId, "Ana’s words.");
    await joinStory(anonymous(), storyId, nameInTest("Cy"));
    const id = await userIdOf(testEnv.env.DB, ben);
    refreshed.length = 0;

    const response = await erase(ben);

    expect(response.status).toBe(204);
    expect(response.headers.get("Set-Cookie")).toBe(
      "andthen_bt=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax",
    );
    expect(clerkDeletions).toEqual([]);
    expect(refreshed).toContain(storyId);
    const view = await readStory(ana, storyId);
    expect(view.participants.map(({ displayName }) => displayName)).toEqual([
      nameInTest("Ana"),
      nameInTest("Cy"),
    ]);
    expect(view.turn.holderId).toBe(view.participants[1]?.id);
    expect(view.passages[1]).toMatchObject({
      authorName: "Deleted user",
      authorDeleted: true,
      removed: true,
      text: "",
    });
    expect(view.passages[2]?.authorDeleted).toBeUndefined();
    expect(
      await rows("SELECT id FROM users WHERE id = ? AND browser_token_hash IS NULL", id),
    ).toHaveLength(1);
    expect(await me(ben)).toMatchObject({ displayName: null, holdsData: false });
  });

  it("frees the display name for someone else", async () => {
    const ana = anonymous();
    await createStory(ana, nameInTest("Ana"));

    await erase(ana);

    const another = anonymous();
    await createStory(another, nameInTest("Ana"));
    expect(await me(another)).toMatchObject({ displayName: nameInTest("Ana") });
  });

  it("leaves others' story, list, left and join pages working", async () => {
    const { ana, ben, storyId } = await story();
    await ana.post(`/api/stories/${storyId}/leave`, {});

    await erase(ana);

    expect((await readStory(ben, storyId)).passages[0]?.authorDeleted).toBe(true);
    const list = myStoriesResponseSchema.parse(await (await ben.get("/api/stories")).json());
    expect(list.stories).toMatchObject([{ id: storyId, opening: "", openingRemoved: true }]);
    const stranger = await anonymous().get(`/api/stories/${storyId}`);
    expect(notParticipantErrorBodySchema.parse(await stranger.json())).toMatchObject({
      openingRemoved: true,
      writerNames: [nameInTest("Ben")],
    });
    await ben.post(`/api/stories/${storyId}/leave`, {});
    expect(await readError(await ben.get(`/api/stories/${storyId}`))).toBe("left_story");
  });

  it("keeps a deleted writer's text from the suggestion prompt", async () => {
    const { ana, ben, storyId } = await story();
    await ben.steps.write(storyId, "Ben’s words.");
    await ana.steps.write(storyId, "Ana’s words.");
    await erase(ben);
    await giveSuggestionConsent(ana);
    const joiner = anonymous();
    await joinStory(joiner, storyId, nameInTest("Cy"));
    await giveSuggestionConsent(joiner);
    shownToModel.length = 0;

    const view = await readStory(ana, storyId);
    const holder = view.turn.holderId === view.me ? ana : joiner;
    expect((await holder.post(`/api/stories/${storyId}/suggestions`, {})).status).toBe(200);

    expect(shownToModel[0]).toContain("Ana’s words.");
    expect(shownToModel[0]).not.toContain("Ben’s words.");
  });

  it("answers 204 to someone we hold nothing about, and makes no user", async () => {
    const before = await userCount();

    const response = await erase(anonymous());

    expect(response.status).toBe(204);
    expect(await userCount()).toBe(before);
  });

  it("says it holds data for a user and for anyone signed in", async () => {
    const visitor = anonymous();
    expect((await me(visitor)).holdsData).toBe(false);
    await accepting(visitor);
    expect((await me(visitor)).holdsData).toBe(true);
    expect((await me(await signedIn("user_nothing_yet"))).holdsData).toBe(true);
  });

  it("deletes a store app's device user", async () => {
    const phone = createPhone(app, env);
    await createStory(phone, nameInTest("Ana"));

    const response = await erase(phone);

    expect(response.status).toBe(204);
    expect((await me(phone)).holdsData).toBe(false);
  });

  it("empties an account, deletes it at Clerk and remembers only its hash", async () => {
    const ana = await signedIn("user_delete");
    const { storyId, ben } = await story(ana);
    const account = await findUserByClerkUserId(testEnv.env.DB, "user_delete");

    const response = await erase(ana);

    expect(response.status).toBe(204);
    expect(clerkDeletions).toEqual(["user_delete"]);
    expect(await findUserByClerkUserId(testEnv.env.DB, "user_delete")).toBeNull();
    expect(await isDeletedClerkUser(testEnv.env.DB, await hashClerkUserId("user_delete"))).toBe(
      true,
    );
    expect((await readStory(ben, storyId)).passages[0]?.authorDeleted).toBe(true);
    expect(
      await rows("SELECT id FROM users WHERE id = ? AND deleted_at IS NOT NULL", account?.id ?? ""),
    ).toHaveLength(1);
  });

  it("also deletes the device user a signed-in request names and never merged", async () => {
    const browser = anonymous();
    await createStory(browser, nameInTest("Device"));
    const deviceUserId = await userIdOf(testEnv.env.DB, browser);
    await signedIn("user_both", browser);
    await accepting(browser);
    const account = await findUserByClerkUserId(testEnv.env.DB, "user_both");

    expect((await erase(browser)).status).toBe(204);

    expect(
      await rows(
        "SELECT id FROM users WHERE id IN (?, ?) AND deleted_at IS NOT NULL",
        deviceUserId,
        account?.id ?? "",
      ),
    ).toHaveLength(2);
  });

  it("remembers an account that had no user here", async () => {
    const before = await userCount();

    expect((await erase(await signedIn("user_empty"))).status).toBe(204);

    expect(await userCount()).toBe(before);
    expect(await isDeletedClerkUser(testEnv.env.DB, await hashClerkUserId("user_empty"))).toBe(
      true,
    );
  });

  it("changes nothing when it couldn't delete the Clerk user for want of a key", async () => {
    const browser = createBrowser(appWith(null), env, ORIGIN);
    await signedIn("user_no_key", browser);
    await createStory(browser, nameInTest("Ana"));

    const response = await erase(browser);

    expect(response.status).toBe(500);
    expect(await me(browser)).toMatchObject({ displayName: nameInTest("Ana") });
    expect(await isDeletedClerkUser(testEnv.env.DB, await hashClerkUserId("user_no_key"))).toBe(
      false,
    );
  });

  it("needs no key for someone with no account", async () => {
    const browser = createBrowser(appWith(null), env, ORIGIN);
    await createStory(browser, nameInTest("Ana"));

    expect((await erase(browser)).status).toBe(204);
  });

  it("answers an error when Clerk fails, and a repeat deletes the Clerk user", async () => {
    const ana = await signedIn("user_clerk_down");
    await createStory(ana, nameInTest("Ana"));
    clerkAnswers = false;

    const failed = await erase(ana);
    clerkAnswers = true;

    expect(await readError(failed)).toBe("internal_error");
    expect(await me(ana)).toMatchObject({ displayName: null, holdsData: true });
    expect((await erase(ana)).status).toBe(204);
    expect(clerkDeletions).toEqual(["user_clerk_down", "user_clerk_down"]);
  });

  it("refuses to make a user for a deleted account's session, which still verifies", async () => {
    const { storyId } = await story();
    const late = await signedIn("user_late");
    await erase(late);
    const before = await userCount();

    const acceptance = await late.post(`${ME}/legal-document-acceptances`, TERMS);
    const merge = await late.put(`${ME}/account`, {});
    const create = await late.post("/api/stories", {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      displayName: "Late",
      opening: "Late.",
    });
    const join = await late.post(`/api/stories/${storyId}/participants`, {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      displayName: "Late",
    });

    for (const answer of [acceptance, merge]) {
      expect([answer.status, await readError(answer)]).toEqual([401, "invalid_session_token"]);
    }
    // With no user there is no acceptance, and accepting is what is refused above.
    for (const answer of [create, join]) {
      expect(await readError(answer)).toBe("legal_document_acceptance_missing");
    }
    expect(await userCount()).toBe(before);
    const list = await late.get("/api/stories");
    expect(myStoriesResponseSchema.parse(await list.json()).stories).toEqual([]);
  });

  it("refuses to merge a device user into a deleted account", async () => {
    const browser = anonymous();
    await createStory(browser, nameInTest("Ana"));
    const deviceUserId = await userIdOf(testEnv.env.DB, browser);
    await erase(await signedIn("user_late_merge"));
    await signedIn("user_late_merge", browser);

    const response = await browser.put(`${ME}/account`, {});

    expect(response.status).toBe(401);
    expect(
      await rows("SELECT id FROM users WHERE id = ? AND clerk_user_id IS NULL", deviceUserId),
    ).toHaveLength(1);
  });

  // The deletion runs after the racing request has passed its checks and before it writes.
  it.each([
    [
      "a join",
      async (writer: Browser, storyId: string) => {
        await writer.post(`/api/stories/${storyId}/leave`, {});
        const other = await createStory(anonymous(), nameInTest("Cy"));

        return () =>
          writer.post(`/api/stories/${other}/participants`, {
            copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
          });
      },
    ],
    [
      "a passage",
      async (writer: Browser, storyId: string) => {
        const { turn } = await readStory(writer, storyId);

        return () =>
          writer.post(`/api/stories/${storyId}/passages`, {
            text: "Racing.",
            turnVersion: turn.version,
            startsParagraph: false,
          });
      },
    ],
  ])("writes nothing for %s that the deletion overtook", async (_what, prepare) => {
    const { ben, storyId } = await story();
    const send = await prepare(ben, storyId);
    const id = await userIdOf(testEnv.env.DB, ben);
    const token = ben.cookies.get("andthen_bt") ?? "";
    const eraser = anonymous();
    eraser.cookies.set("andthen_bt", token);
    const racing = beforeWrite(testEnv.env.DB, () => erase(eraser));
    const original = env.DB;
    Object.assign(env, { DB: racing });

    const response = await send();
    Object.assign(env, { DB: original });

    expect(response.ok).toBe(false);
    expect(
      await rows("SELECT id FROM participants WHERE user_id = ? AND left_at IS NULL", id),
    ).toEqual([]);
    expect(await rows("SELECT id FROM passages WHERE author_id = ? AND text <> ''", id)).toEqual(
      [],
    );
  });

  // Starting a story loads nothing in a batch, so its first batch is the write.
  it("writes nothing for a new story that the deletion overtook", async () => {
    const browser = anonymous();
    await createStory(browser, nameInTest("Ana"));
    const id = await userIdOf(testEnv.env.DB, browser);
    const eraser = anonymous();
    eraser.cookies.set("andthen_bt", browser.cookies.get("andthen_bt") ?? "");
    const original = env.DB;
    Object.assign(env, { DB: beforeWrite(original, () => erase(eraser), { loads: 0 }) });

    const response = await browser.post("/api/stories", {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      opening: "Racing.",
    });
    Object.assign(env, { DB: original });

    expect(response.ok).toBe(false);
    expect(await rows("SELECT id FROM passages WHERE author_id = ? AND text <> ''", id)).toEqual(
      [],
    );
  });

  // A push goes out while the deletion is still running, so it can read an opening not yet erased.
  // One story would hide that: its push is read after the erasure.
  it("quotes no opening the deleted writer wrote in the pushes its leaves send", async () => {
    const browser = anonymous();
    const ben = anonymous();
    const cy = anonymous();
    const openedByDevice = await createStory(browser, nameInTest("Device"), "Secret device.");
    await signedIn("user_quoted", browser);
    await accepting(browser);
    browser.displayName = null;
    await joinStory(browser, openedByDevice, nameInTest("Ana"));
    await joinStory(ben, openedByDevice, nameInTest("Ben"));
    for (const opening of ["Secret one.", "Secret two.", "Secret three."]) {
      const storyId = await createStory(browser, nameInTest("Ana"), opening);
      await joinStory(ben, storyId, nameInTest("Ben"));
      await joinStory(cy, storyId, nameInTest("Cy"));
      await ben.steps.write(storyId, "Ben’s words.");
      await cy.steps.write(storyId, "Cy’s words.");
    }
    const subscribed = await putPushSubscription(ben, {
      endpoint: "https://fcm.googleapis.com/send/ben-quoted",
      keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
    });
    expect(subscribed.status).toBe(204);
    await Promise.all([...browser.backgroundWork, ...ben.backgroundWork, ...cy.backgroundWork]);
    pushes.sent.length = 0;

    expect((await erase(browser)).status).toBe(204);

    expect(pushes.sent).toHaveLength(4);
    expect(JSON.stringify(pushes.sent)).not.toContain("Secret");
  });

  // The limit is on the request, however many users it names: past it, pushes would use up the
  // external calls Clerk needs.
  it("shares one limit of leaves between the account's user and the device's", async () => {
    const browser = anonymous();
    const half = SUSPENSION_LEAVES_PER_REQUEST / 2;
    await createStory(browser, nameInTest("Device"));
    const deviceId = await userIdOf(testEnv.env.DB, browser);
    await storeStories(deviceId, half);
    await signedIn("user_many", browser);
    await accepting(browser);
    browser.displayName = null;
    await createStory(browser, nameInTest("Account"));
    const account = await findUserByClerkUserId(testEnv.env.DB, "user_many");
    await storeStories(account?.id ?? "", half - 1);
    const writing = () =>
      rows(
        "SELECT id FROM participants WHERE user_id IN (?, ?) AND left_at IS NULL",
        deviceId,
        account?.id ?? "",
      );

    const first = await erase(browser);

    expect([first.status, await readError(first)]).toEqual([409, "stale_turn"]);
    expect(await writing()).toHaveLength(1);
    expect((await erase(browser)).status).toBe(204);
    expect(await writing()).toEqual([]);
  });

  // Another tab's sign-in moves what the device held to the account, and this one goes on asking with
  // the device token. A 204 would say that what is still there had been deleted.
  it("finds nobody once a merge has taken the device's user", async () => {
    const browser = anonymous();
    const storyId = await createStory(browser, nameInTest("Ana"), "Still here.");
    await accepting(await signedIn("user_merged_before"));
    await signedIn("user_merged_before", browser);
    expect((await browser.put(`${ME}/account`, {})).status).toBe(204);
    const sessionToken = browser.sessionToken;
    browser.sessionToken = null;

    const response = await erase(browser);
    browser.sessionToken = sessionToken;

    expect([response.status, await readError(response)]).toEqual([404, "not_found"]);
    expect((await readStory(browser, storyId)).passages[0]?.text).toBe("Still here.");
  });

  // A merge moves what the device held to the account while the deletion runs.
  it("finds nobody when a merge takes the user it was erasing", async () => {
    await accepting(await signedIn("user_merging"));
    const browser = anonymous();
    await accepting(browser);
    const merging = await signedIn("user_merging");
    merging.cookies.set("andthen_bt", browser.cookies.get("andthen_bt") ?? "");
    const original = env.DB;
    let merged = 0;
    const merge = async () => {
      merged = (await merging.put(`${ME}/account`, {}, { env: { ...env, DB: original } })).status;
    };
    Object.assign(env, { DB: beforeWrite(original, merge, { loads: 0 }) });

    const response = await erase(browser);
    Object.assign(env, { DB: original });

    expect(merged).toBe(204);
    expect([response.status, await readError(response)]).toEqual([404, "not_found"]);
  });

  // The user can't be found again here either, but what it held has gone.
  it("says it is done when another deletion erased the user it was erasing", async () => {
    const { storyId } = await story();
    const browser = anonymous();
    await accepting(browser);
    const eraser = anonymous();
    eraser.cookies.set("andthen_bt", browser.cookies.get("andthen_bt") ?? "");
    const original = env.DB;
    let held = true;
    // A join keeps the first erasure from writing, and the other deletion then finishes the user.
    const raced: Pick<D1Database, "prepare" | "batch"> = {
      prepare: (query) => original.prepare(query),
      batch: async <T>(statements: D1PreparedStatement[]) => {
        if (!held) {
          return original.batch<T>(statements);
        }
        held = false;
        Object.assign(env, { DB: original });
        await joinStory(browser, storyId, nameInTest("Late"));
        const results = await original.batch<T>(statements);
        expect((await erase(eraser)).status).toBe(204);

        return results;
      },
    };
    Object.assign(env, { DB: raced });

    const response = await erase(browser);
    Object.assign(env, { DB: original });

    expect(response.status).toBe(204);
  });

  it("keeps the owner from restoring a deleted writer's passage", async () => {
    const { ana, ben, storyId } = await story();
    const opening = (await readStory(ben, storyId)).passages[0]?.id ?? "";
    await erase(ana);

    const response = await createModerator(app, env).post(`/api/passages/${opening}/restore`, {});

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "author_deleted" });
    expect((await readStory(ben, storyId)).passages[0]?.removed).toBe(true);
  });
});
