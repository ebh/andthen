import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { leftStoryErrorBodySchema } from "../../shared/api";
import { newStoryState } from "../../shared/turnOrder";
import { LEAVE_ATTEMPTS, SUSPENSION_LEAVES_PER_REQUEST } from "../config";
import { createStory as insertStory } from "../db/storyRepo";
import { copyrightTermsLegalDocumentAcceptance } from "../stories/legalDocumentAcceptance";
import {
  createBrowser,
  createStory,
  createTestApp,
  joinStory,
  nameInTest,
  readError,
  readStory,
  T0,
  COPYRIGHT_TERMS_VERSION,
  type Browser,
  type Clock,
} from "../testing/browser";
import { createModerator } from "../testing/moderator";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { displayNameInput, insertUser, userIdOf } from "../testing/users";

async function writersOf(browser: Browser, storyId: string): Promise<number> {
  return (await readStory(browser, storyId)).participants.length;
}

async function refusal(response: Response): Promise<[number, string]> {
  return [response.status, await readError(response)];
}

describe("a suspended user", () => {
  let testEnv: TestEnv;
  let env: Env;
  const clock: Clock = { now: T0 };
  const app = createTestApp(clock);

  beforeAll(async () => {
    testEnv = await createTestEnv();
    env = Object.assign({}, testEnv.env, {
      STORY_ROOM: { getByName: () => ({ notify: () => Promise.resolve() }) },
    });
    vi.spyOn(console, "log").mockImplementation(() => undefined);
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await testEnv.dispose();
  });

  const newBrowser = () => createBrowser(app, env);
  const userId = (browser: Browser) => userIdOf(testEnv.env.DB, browser);

  async function act(action: "suspend" | "unsuspend", id: string): Promise<Response> {
    const owner = createModerator(app, env);
    const response = await owner.post(`/api/users/${id}/${action}`, {});
    await Promise.all(owner.backgroundWork);

    return response;
  }

  // Ana starts, Ben joins and takes the turn.
  async function story(suffix = "") {
    const ana = newBrowser();
    const ben = newBrowser();
    const storyId = await createStory(ana, nameInTest(`Ana${suffix}`));
    await joinStory(ben, storyId, nameInTest(`Ben${suffix}`));

    return { ana, ben, storyId };
  }

  async function count(sql: string, value: string): Promise<number> {
    const result = await testEnv.env.DB.prepare(sql).bind(value).all();

    return result.results.length;
  }

  const passagesBy = (id: string) => count("SELECT id FROM passages WHERE author_id = ?", id);
  const activeRows = (id: string) =>
    count("SELECT id FROM participants WHERE user_id = ? AND left_at IS NULL", id);

  const REFUSED = [403, "user_suspended"];

  it("is taken out of every story, keeps their passages and hears why", async () => {
    const { ana, ben, storyId } = await story();
    await ben.steps.write(storyId, "Ben’s turn.");
    const id = await userId(ben);
    const own = await createStory(ben);

    const response = await act("suspend", id);

    expect(response.status).toBe(204);
    expect(await activeRows(id)).toBe(0);
    expect(await passagesBy(id)).toBe(2);
    expect(await writersOf(ana, storyId)).toBe(1);
    for (const left of [storyId, own]) {
      const page = await ben.get(`/api/stories/${left}`);
      expect(leftStoryErrorBodySchema.parse(await page.json()).suspended).toBe(true);
    }
  });

  it("can't write, join, rejoin, start or ask for suggestions", async () => {
    const { ben, storyId } = await story();
    const other = await story("2");
    await act("suspend", await userId(ben));

    expect(
      await refusal(
        await ben.post(`/api/stories/${storyId}/passages`, {
          text: "More.",
          turnVersion: 0,
          startsParagraph: false,
        }),
      ),
    ).toEqual(REFUSED);
    expect(await refusal(await ben.post(`/api/stories/${storyId}/suggestions`, {}))).toEqual(
      REFUSED,
    );
    expect(
      await refusal(
        await ben.post(`/api/stories/${storyId}/rejoin`, {
          copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
        }),
      ),
    ).toEqual(REFUSED);
    expect(
      await refusal(
        await ben.post(`/api/stories/${other.storyId}/participants`, {
          copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
        }),
      ),
    ).toEqual(REFUSED);
    expect(
      await refusal(
        await ben.post("/api/stories", {
          copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
          opening: "Once.",
        }),
      ),
    ).toEqual(REFUSED);
  });

  // Pins the order: nobody is asked to agree to the terms only to be refused afterwards.
  it("hears of the suspension, not of terms they have yet to accept", async () => {
    const { ben, storyId } = await story();
    const inStory = await story("3");
    await ben.steps.join(inStory.storyId);
    await ben.steps.leave(inStory.storyId);
    const id = await userId(ben);
    await testEnv.env.DB.prepare("DELETE FROM legal_document_acceptances WHERE user_id = ?")
      .bind(id)
      .run();
    await testEnv.env.DB.prepare("UPDATE users SET suspended_at = 1 WHERE id = ?").bind(id).run();
    const agreed = { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION };
    const other = await story("4");

    const answers = await Promise.all(
      [
        ["/api/stories", { ...agreed, opening: "Once." }] as const,
        [`/api/stories/${other.storyId}/participants`, agreed] as const,
        [`/api/stories/${inStory.storyId}/rejoin`, agreed] as const,
        [
          `/api/stories/${storyId}/passages`,
          { text: "More.", turnVersion: 0, startsParagraph: false },
        ] as const,
      ].map(async ([path, body]) => refusal(await ben.post(path, body))),
    );

    expect(answers).toEqual([REFUSED, REFUSED, REFUSED, REFUSED]);
  });

  it("can still report a passage in a story they are in", async () => {
    const { ben, storyId } = await story();
    const passageId = (await readStory(ben, storyId)).passages[0]?.id;
    await testEnv.env.DB.prepare("UPDATE users SET suspended_at = 1 WHERE id = ?")
      .bind(await userId(ben))
      .run();

    const response = await ben.post(`/api/stories/${storyId}/reports`, {
      passageId,
      reason: "other",
    });

    expect(response.status).toBe(201);
  });

  it("can write again once unsuspended, and is put back in no story", async () => {
    const { ben, storyId } = await story();
    const id = await userId(ben);
    await act("suspend", id);

    expect((await act("unsuspend", id)).status).toBe(204);
    expect((await act("unsuspend", id)).status).toBe(204);
    expect(await activeRows(id)).toBe(0);
    const back = await ben.post(`/api/stories/${storyId}/rejoin`, {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
    });
    expect(back.status).toBe(204);
    expect(await activeRows(id)).toBe(1);
  });

  it.each(["suspend", "unsuspend"] as const)("can't %s a user who isn't there", async (action) => {
    expect((await act(action, "nobody")).status).toBe(404);
  });

  it("leaves so many stories a call, and the rest on the next", async () => {
    const id = await insertUser(testEnv.env.DB, "in-many-stories", "Ben in many");
    const storyIds = Array.from(
      { length: SUSPENSION_LEAVES_PER_REQUEST + 1 },
      (_, index) => `sl${index.toString().padStart(3, "0")}`,
    );
    await Promise.all(
      storyIds.map((storyId) =>
        insertStory(testEnv.env.DB, {
          storyId,
          now: T0,
          state: newStoryState(),
          creator: { id: `p-${storyId}`, position: 0, userId: id },
          displayName: displayNameInput("Ben in many"),
          opening: { id: `o-${storyId}`, text: "Once." },
          legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance(id, storyId, T0),
        }),
      ),
    );

    vi.mocked(console.log).mockClear();
    const first = await act("suspend", id);

    expect(await refusal(first)).toEqual([409, "stale_turn"]);
    expect(vi.mocked(console.log).mock.calls).toEqual([
      ["Moderation", { action: "suspend", id, outcome: "unfinished" }],
    ]);
    expect(await activeRows(id)).toBe(1);
    expect((await act("suspend", id)).status).toBe(204);
    expect(await activeRows(id)).toBe(0);
  });

  it("gives up on a story that keeps moving on, and can be suspended again", async () => {
    const { ben, storyId } = await story();
    const id = await userId(ben);
    // Each load of the story is followed by a write that moves its turn, so no leave lands.
    const DB = testEnv.env.DB;
    let moves = 0;
    const moving = {
      prepare: (sql: string) => DB.prepare(sql),
      batch: async (statements: D1PreparedStatement[]) => {
        const results = await DB.batch(statements);
        if (statements.length === 2) {
          moves += 1;
          await DB.prepare("UPDATE stories SET turn_version = turn_version + 1 WHERE id = ?")
            .bind(storyId)
            .run();
        }

        return results;
      },
    };
    const owner = createModerator(app, { ...env, DB: Object.assign({}, DB, moving) });

    const response = await owner.post(`/api/users/${id}/suspend`, {});

    expect(await refusal(response)).toEqual([409, "stale_turn"]);
    expect(moves).toBe(LEAVE_ATTEMPTS);
    expect((await act("suspend", id)).status).toBe(204);
    expect(await activeRows(id)).toBe(0);
  });

  // The writer is read, then suspended before the write lands.
  async function suspendedMidRequest(
    browser: Browser,
    path: string,
    body: unknown,
  ): Promise<Response> {
    const id = await userId(browser);
    const DB = testEnv.env.DB;
    // A load only selects, so the first batch holding an insert or update is the guarded write.
    let writing = false;
    const suspendFirst = {
      prepare: (sql: string) => {
        writing ||= /^\s*(?:INSERT|UPDATE)\b/u.test(sql);

        return DB.prepare(sql);
      },
      batch: async (statements: D1PreparedStatement[]) => {
        if (writing) {
          await DB.prepare("UPDATE users SET suspended_at = 1 WHERE id = ?").bind(id).run();
        }

        return DB.batch(statements);
      },
    };

    return browser.post(path, body, { env: { ...env, DB: suspendFirst } });
  }

  it("writes no passage when suspended after being read, and leaves the turn", async () => {
    const { ben, storyId } = await story();
    const before = (await readStory(ben, storyId)).turn;

    const response = await suspendedMidRequest(ben, `/api/stories/${storyId}/passages`, {
      text: "Too late.",
      turnVersion: before.version,
      startsParagraph: false,
    });

    expect(await refusal(response)).toEqual(REFUSED);
    expect(await passagesBy(await userId(ben))).toBe(0);
    expect((await readStory(ben, storyId)).turn).toEqual(before);
  });

  it("starts no story when suspended after being read", async () => {
    const ben = newBrowser();
    await createStory(ben, nameInTest("Ben"));
    const id = await userId(ben);

    const response = await suspendedMidRequest(ben, "/api/stories", {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      opening: "Too late.",
    });

    expect(await refusal(response)).toEqual(REFUSED);
    expect(await passagesBy(id)).toBe(1);
    expect(await activeRows(id)).toBe(1);
  });

  it("joins no story when suspended after being read", async () => {
    const { storyId } = await story();
    const cy = newBrowser();
    await createStory(cy, nameInTest("Cy"));
    const id = await userId(cy);

    const response = await suspendedMidRequest(cy, `/api/stories/${storyId}/participants`, {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
    });

    expect(await refusal(response)).toEqual(REFUSED);
    expect(await activeRows(id)).toBe(1);
  });

  it("rejoins no story when suspended after being read", async () => {
    const { ben, storyId } = await story();
    await ben.steps.leave(storyId);

    const response = await suspendedMidRequest(ben, `/api/stories/${storyId}/rejoin`, {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
    });

    expect(await refusal(response)).toEqual(REFUSED);
    expect(await activeRows(await userId(ben))).toBe(0);
  });
});
