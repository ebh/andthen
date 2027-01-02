import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { leftStoryErrorBodySchema } from "../../shared/api";
import { COPYRIGHT_TERMS_ID, currentVersion } from "../../shared/legalDocuments";
import { MAX_PARTICIPANTS, TURN_WINDOW_MS } from "../../shared/validation";
import { loadStory, rejoinStory } from "../db/storyRepo";
import {
  accepting,
  COPYRIGHT_TERMS_VERSION,
  createBrowser,
  createStory,
  createTestApp,
  joinStory,
  newDisplayName,
  readError,
  readStory,
  T0,
  type Browser,
  type Clock,
} from "../testing/browser";
import { gateLoads } from "../testing/gatedDb";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { insertUser, userIdOf } from "../testing/users";
import { copyrightTermsLegalDocumentAcceptance } from "./legalDocumentAcceptance";

const OUTDATED = COPYRIGHT_TERMS_VERSION + 1;

// Each write as a client sends it, with `fields` changed. `env` replaces the bindings.
const withEnv = (env: object | undefined) => (env === undefined ? {} : { env });
const create = (browser: Browser, fields: object = {}) =>
  browser.post("/api/stories", {
    copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
    displayName: newDisplayName(),
    opening: "Once.",
    ...fields,
  });
const join = (browser: Browser, storyId: string, fields: object = {}, env?: object) =>
  browser.post(
    `/api/stories/${storyId}/participants`,
    { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION, displayName: newDisplayName(), ...fields },
    withEnv(env),
  );
const rejoin = (browser: Browser, storyId: string, body: object = {}, env?: object) =>
  browser.post(`/api/stories/${storyId}/rejoin`, body, withEnv(env));
const write = (browser: Browser, storyId: string, text = "Then.") =>
  browser.post(`/api/stories/${storyId}/passages`, {
    text,
    turnVersion: 1,
    startsParagraph: false,
  });

/** The status and code of an answer, which a refusal over a legal document acceptance has both of. */
async function refusal(response: Response): Promise<[number, string]> {
  return [response.status, await readError(response)];
}

const REFUSED = [403, "legal_document_acceptance_missing"];

async function missingFor(browser: Browser, storyId: string): Promise<unknown> {
  const response = await browser.get(`/api/stories/${storyId}`);

  return leftStoryErrorBodySchema.parse(await response.json()).missingLegalDocumentAcceptances;
}

describe("the legal document acceptances a write needs", () => {
  let testEnv: TestEnv;
  const clock: Clock = { now: T0 };
  const app = createTestApp(clock);

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  const newBrowser = () => createBrowser(app, testEnv.env);

  // Ana started the story and Ben joined, so Ben holds the turn at version 1.
  async function twoPersonStory(): Promise<{ ana: Browser; ben: Browser; storyId: string }> {
    clock.now = T0;
    const [ana, ben] = [newBrowser(), newBrowser()];
    const storyId = await createStory(ana);
    await joinStory(ben, storyId);

    return { ana, ben, storyId };
  }

  /** The copyright terms versions recorded for a story, by the user who gave them. */
  async function storyRows(storyId: string): Promise<{ userId: string; version: number }[]> {
    const result = await testEnv.env.DB.prepare(
      `SELECT user_id AS userId, version FROM legal_document_acceptances
       WHERE story_id = ? AND legal_document_id = ? ORDER BY accepted_at, user_id`,
    )
      .bind(storyId, COPYRIGHT_TERMS_ID)
      .all();

    return z.array(z.object({ userId: z.string(), version: z.number() })).parse(result.results);
  }

  async function count(table: "users" | "participants" | "stories"): Promise<number> {
    const row = await testEnv.env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first();

    return z.object({ n: z.number() }).parse(row).n;
  }

  // Takes the user back to before they accepted the current terms of service.
  async function forgetTermsOfService(browser: Browser): Promise<void> {
    await testEnv.env.DB.prepare(
      "DELETE FROM legal_document_acceptances WHERE user_id = ? AND story_id IS NULL",
    )
      .bind(await userIdOf(testEnv.env.DB, browser))
      .run();
  }

  // As for a writer who joined before copyright terms were recorded.
  async function forgetCopyrightTerms(browser: Browser, storyId: string): Promise<void> {
    await testEnv.env.DB.prepare(
      "DELETE FROM legal_document_acceptances WHERE user_id = ? AND story_id = ?",
    )
      .bind(await userIdOf(testEnv.env.DB, browser), storyId)
      .run();
  }

  describe("starting a story", () => {
    it("is refused to someone with no user, who gets no user and no cookie", async () => {
      const users = await count("users");
      const stories = await count("stories");
      const stranger = newBrowser();

      const response = await create(stranger);

      expect(await refusal(response)).toEqual(REFUSED);
      expect(response.headers.getSetCookie()).toEqual([]);
      expect([await count("users"), await count("stories")]).toEqual([users, stories]);
    });

    it("is refused before the name and the opening are looked at", async () => {
      expect(await refusal(await create(newBrowser(), { displayName: "", opening: "" }))).toEqual(
        REFUSED,
      );
    });

    it("is refused for copyright terms that are not current, and needs them named", async () => {
      const ana = await accepting(newBrowser());
      const stories = await count("stories");

      expect(await refusal(await create(ana, { copyrightTermsVersion: OUTDATED }))).toEqual(
        REFUSED,
      );
      const unnamed = await create(ana, { copyrightTermsVersion: undefined });

      expect(unnamed.status).toBe(400);
      expect(await readError(unnamed)).toBe("bad_request");
      expect(await count("stories")).toBe(stories);
    });

    it("records the copyright terms for the new story", async () => {
      const ana = newBrowser();

      const storyId = await createStory(ana);

      expect(await storyRows(storyId)).toEqual([
        { userId: await userIdOf(testEnv.env.DB, ana), version: COPYRIGHT_TERMS_VERSION },
      ]);
    });
  });

  describe("joining", () => {
    it("is refused without the terms of service, after the story is found, and creates no user", async () => {
      const { storyId } = await twoPersonStory();
      const users = await count("users");

      expect(await refusal(await join(newBrowser(), storyId, { displayName: "" }))).toEqual(
        REFUSED,
      );
      const unknown = await join(newBrowser(), "zzzzz");

      expect(unknown.status).toBe(404);
      expect(await count("users")).toBe(users);
    });

    it("is refused for copyright terms that are not current, and adds nothing", async () => {
      const { storyId } = await twoPersonStory();
      const cat = await accepting(newBrowser());
      const participants = await count("participants");

      expect(await refusal(await join(cat, storyId, { copyrightTermsVersion: OUTDATED }))).toEqual(
        REFUSED,
      );

      expect(await count("participants")).toBe(participants);
      expect(await storyRows(storyId)).toHaveLength(2);
    });

    it("records the copyright terms for the joiner", async () => {
      const { ben, storyId } = await twoPersonStory();

      expect(await storyRows(storyId)).toContainEqual({
        userId: await userIdOf(testEnv.env.DB, ben),
        version: COPYRIGHT_TERMS_VERSION,
      });
    });

    it("writes no participant and no legal document acceptance for a join that lost a race", async () => {
      const { storyId } = await twoPersonStory();
      const joiners = [await accepting(newBrowser()), await accepting(newBrowser())];
      const env = { DB: gateLoads(testEnv.env.DB, 2) };

      const responses = await Promise.all(joiners.map((joiner) => join(joiner, storyId, {}, env)));

      expect(responses.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([201, 409]);
      expect((await loadStory(testEnv.env.DB, storyId))?.participants).toHaveLength(3);
      expect(await storyRows(storyId)).toHaveLength(3);
    });
  });

  // Pins that a text agreed to once stops counting when a newer version replaces it.
  it("refuses a write on an acceptance of an older version of the terms of service", async () => {
    const { ben, storyId } = await twoPersonStory();
    await testEnv.env.DB.prepare(
      "UPDATE legal_document_acceptances SET version = ? WHERE user_id = ? AND story_id IS NULL",
    )
      .bind(currentVersion("terms-of-service").version - 1, await userIdOf(testEnv.env.DB, ben))
      .run();

    expect(await refusal(await write(ben, storyId))).toEqual(REFUSED);
  });

  describe("adding a passage", () => {
    it("is refused to a writer who has not accepted the current terms of service", async () => {
      const { ben, storyId } = await twoPersonStory();
      await forgetTermsOfService(ben);

      // Refused before the text is looked at.
      expect(await refusal(await write(ben, storyId, ""))).toEqual(REFUSED);

      expect((await readStory(ben, storyId)).passages).toHaveLength(1);
    });

    it("says first that the caller is no participant, or has left", async () => {
      const { ben, storyId } = await twoPersonStory();
      await ben.post(`/api/stories/${storyId}/leave`, {});
      await forgetTermsOfService(ben);

      const stranger = await write(newBrowser(), storyId);
      const leaver = await write(ben, storyId);

      expect([await readError(stranger), await readError(leaver)]).toEqual([
        "not_participant",
        "left_story",
      ]);
    });

    it("never refuses skipping, leaving or saving the last read passage for it", async () => {
      const { ana, storyId } = await twoPersonStory();
      // A third writer, so that skipping Ben has someone to pass the turn to.
      await joinStory(newBrowser(), storyId);
      await forgetTermsOfService(ana);
      const [opening] = (await readStory(ana, storyId)).passages;
      clock.now = T0 + TURN_WINDOW_MS / 2;

      const read = await ana.put(`/api/stories/${storyId}/last-read-passage`, {
        passageId: opening?.id,
      });
      const skipped = await ana.post(`/api/stories/${storyId}/skip`, { turnVersion: 2 });
      const left = await ana.post(`/api/stories/${storyId}/leave`, {});

      expect([read.status, skipped.status, left.status]).toEqual([204, 204, 204]);
    });
  });

  async function leftByBen(): Promise<{ ben: Browser; storyId: string }> {
    const { ben, storyId } = await twoPersonStory();
    await ben.post(`/api/stories/${storyId}/leave`, {});

    return { ben, storyId };
  }

  describe("rejoining", () => {
    it("asks nothing new of someone who accepted the copyright terms for the story", async () => {
      const { ben, storyId } = await leftByBen();

      expect(await missingFor(ben, storyId)).toEqual([]);
      expect((await rejoin(ben, storyId, { copyrightTermsVersion: OUTDATED })).status).toBe(204);
      expect(await storyRows(storyId)).toHaveLength(2);
    });

    it("needs the current copyright terms of someone with none for the story", async () => {
      const { ben, storyId } = await leftByBen();
      await forgetCopyrightTerms(ben, storyId);

      expect(await missingFor(ben, storyId)).toEqual([
        {
          legalDocumentId: COPYRIGHT_TERMS_ID,
          version: currentVersion(COPYRIGHT_TERMS_ID).version,
        },
      ]);
      expect(await refusal(await rejoin(ben, storyId))).toEqual(REFUSED);
      expect(
        await refusal(await rejoin(ben, storyId, { copyrightTermsVersion: OUTDATED })),
      ).toEqual(REFUSED);
      expect(await storyRows(storyId)).toHaveLength(1);

      const response = await rejoin(ben, storyId, {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      });

      expect(response.status).toBe(204);
      expect(await storyRows(storyId)).toContainEqual({
        userId: await userIdOf(testEnv.env.DB, ben),
        version: COPYRIGHT_TERMS_VERSION,
      });
    });

    it("needs the current terms of service", async () => {
      const { ben, storyId } = await leftByBen();
      await forgetTermsOfService(ben);

      expect(await refusal(await rejoin(ben, storyId))).toEqual(REFUSED);
    });

    it("writes one legal document acceptance when two rejoins race", async () => {
      const { ben, storyId } = await leftByBen();
      await forgetCopyrightTerms(ben, storyId);
      const env = { DB: gateLoads(testEnv.env.DB, 2) };
      const body = { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION };

      const responses = await Promise.all([
        rejoin(ben, storyId, body, env),
        rejoin(ben, storyId, body, env),
      ]);

      expect(responses.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([204, 409]);
      expect(await storyRows(storyId)).toHaveLength(2);
    });

    // The route counts first, so only the write's own guard stands between a full story and a row.
    it("writes no legal document acceptance when the write refuses a full story", async () => {
      const { ben, storyId } = await leftByBen();
      await forgetCopyrightTerms(ben, storyId);
      const userId = await userIdOf(testEnv.env.DB, ben);
      for (let position = 2; position <= MAX_PARTICIPANTS; position += 1) {
        const filler = await insertUser(
          testEnv.env.DB,
          `${storyId}-${String(position)}`,
          newDisplayName(),
        );
        await testEnv.env.DB.prepare(
          `INSERT INTO participants (id, story_id, position, user_id, joined_at, display_name,
             display_name_key) VALUES (?, ?, ?, ?, 0, ?, ?)`,
        )
          .bind(filler, storyId, position, filler, filler, filler)
          .run();
      }
      const loaded = await loadStory(testEnv.env.DB, storyId);
      const leaver = loaded?.participants.find((participant) => participant.userId === userId);
      if (loaded === null || leaver === undefined) {
        throw new Error("The story or its leaver is missing");
      }

      const saved = await rejoinStory(testEnv.env.DB, {
        storyId,
        loadedVersion: loaded.state.turnVersion,
        next: loaded.state,
        placeLimit: MAX_PARTICIPANTS,
        participantId: leaver.id,
        position: loaded.nextPosition,
        legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance(userId, storyId, T0),
      });

      expect(saved).toBe(false);
      expect(await storyRows(storyId)).toHaveLength(1);
    });
  });
});
