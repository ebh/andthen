import { currentVersion } from "../../shared/legalDocuments";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
  accepting,
  COPYRIGHT_TERMS_VERSION,
  REFUSED_WORD,
} from "../testing/browser";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import {
  createPassageResponseSchema,
  joinResponseSchema,
  leftStoryErrorBodySchema,
} from "../../shared/api";
import { TURN_WINDOW_MS, MAX_PARTICIPANTS } from "../../shared/validation";
import { displayNameInput, userIdOf, insertUser } from "../testing/users";
import { newStoryState } from "../../shared/turnOrder";
import { addParticipant, loadStory, rejoinStory, renameUser } from "../db/storyRepo";
import { copyrightTermsLegalDocumentAcceptance } from "../stories/legalDocumentAcceptance";
import { beforeWrite, gateLoads } from "../testing/gatedDb";

describe("leaving and rejoining a story", () => {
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

  // Ana starts a story, then each name joins in order. The first joiner holds the turn.
  async function storyWith(
    joinerNames: string[],
  ): Promise<{ storyId: string; as: (name: string) => Browser }> {
    clock.now = T0;
    const ana = newBrowser();
    const storyId = await createStory(ana, nameInTest("Ana"));
    const browsers = new Map<string, Browser>([[nameInTest("Ana"), ana]]);
    for (const name of joinerNames) {
      const browser = newBrowser();
      await joinStory(browser, storyId, name);
      browsers.set(name, browser);
    }

    return {
      storyId,
      as: (name) => {
        const browser = browsers.get(name);
        if (browser === undefined) {
          throw new Error(`${name} is not in the story`);
        }

        return browser;
      },
    };
  }

  describe("POST /api/stories/:storyId/leave", () => {
    // Dee leaves first to prove a non-holder's leave only bumps the version; Ben then leaves while
    // holding, which pins that the route passes the turn on from the leaver's own position.
    it("takes a non-holder out and bumps the version, then passes the turn on when the holder leaves", async () => {
      const { storyId, as } = await storyWith([
        nameInTest("Ben"),
        nameInTest("Cal"),
        nameInTest("Dee"),
      ]);
      const ana = as(nameInTest("Ana"));
      const ben = as(nameInTest("Ben"));
      const dee = as(nameInTest("Dee"));
      const before = await readStory(ana, storyId);

      const nonHolder = await leave(dee, storyId);
      const afterNonHolder = await readStory(ana, storyId);

      expect(nonHolder.status).toBe(204);
      expect(participantNames(afterNonHolder)).toEqual([
        nameInTest("Ana"),
        nameInTest("Ben"),
        nameInTest("Cal"),
      ]);
      expect(afterNonHolder.turn).toEqual({ ...before.turn, version: before.turn.version + 1 });
      expect((await readStory(ben, storyId)).turn.holderId).toBe(before.turn.holderId);

      clock.now = T0 + 1000;

      const holder = await leave(ben, storyId);
      const view = await readStory(ana, storyId);

      expect(holder.status).toBe(204);
      expect(participantNames(view)).toEqual([nameInTest("Ana"), nameInTest("Cal")]);
      expect(view.turn.holderId).toBe(view.participants[1]?.id);
      expect(view.turn.endsAt).toBe(T0 + 1000 + TURN_WINDOW_MS);
    });

    // Ben's passage must stay under his name after he leaves. Every later round is refused with
    // left_story, and the join route reports already_joined, and name_taken because his name still
    // stands beside his passage.
    it("tells a leaver their name and the opening, 403 left_story, and refuses every route to them", async () => {
      const { storyId, as } = await storyWith([nameInTest("Ben")]);
      const ana = as(nameInTest("Ana"));
      const ben = as(nameInTest("Ben"));
      const written = await ben.post(`/api/stories/${storyId}/passages`, {
        text: "Ben's line.",
        turnVersion: 1,
        startsParagraph: false,
      });
      const benId = (await readStory(ben, storyId)).me;
      await leave(ben, storyId);

      const response = await ben.get(`/api/stories/${storyId}`);

      expect(written.status).toBe(201);
      expect(response.status).toBe(403);
      expect(leftStoryErrorBodySchema.parse(await response.json())).toEqual({
        error: "left_story",
        participantId: benId,
        displayName: nameInTest("Ben"),
        opening: "Once upon a time.",
        openingAuthorId: await userIdOf(testEnv.env.DB, ana),
        openingIsMine: false,
        missingLegalDocumentAcceptances: [],
        passageCount: 2,
        lastPassageId: createPassageResponseSchema.parse(await written.json()).passageId,
        turn: {
          holderName: nameInTest("Ana"),
          holderIsWriting: false,
          endsAt: T0 + TURN_WINDOW_MS,
        },
      });
      const view = await readStory(ana, storyId);
      expect(view.participants).toHaveLength(1);
      expect(view.passages.map((turn) => turn.authorName)).toEqual([
        nameInTest("Ana"),
        nameInTest("Ben"),
      ]);

      const refused = [
        await leave(ben, storyId),
        await ben.post(`/api/stories/${storyId}/passages`, {
          text: "Hi.",
          turnVersion: 1,
          startsParagraph: false,
        }),
        await ben.post(`/api/stories/${storyId}/skip`, { turnVersion: 1 }),
        await ben.post(`/api/stories/${storyId}/suggestions`, {}),
      ];

      for (const refusal of refused) {
        expect(refusal.status).toBe(403);
        expect(await readError(refusal)).toBe("left_story");
      }

      const join = await ben.post(joinPath(storyId), {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      });

      expect(join.status).toBe(409);
      expect(await readError(join)).toBe("already_joined");

      const other = await accepting(newBrowser());
      const nameTaken = await other.post(joinPath(storyId), {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
        displayName: nameInTest("Ben").toLowerCase(),
      });

      expect(nameTaken.status).toBe(409);
      expect(await readError(nameTaken)).toBe("name_taken");
    });

    it("refuses someone who was never in the story, an unknown story and a body with anything in it", async () => {
      const { storyId, as } = await storyWith([]);
      const ana = as(nameInTest("Ana"));

      const stranger = await leave(newBrowser(), storyId);
      const unknown = await leave(newBrowser(), "zzzzz");
      const junk = await ana.post(`/api/stories/${storyId}/leave`, { turnVersion: 1 });

      expect(stranger.status).toBe(403);
      expect(await readError(stranger)).toBe("not_participant");
      expect(unknown.status).toBe(404);
      expect(junk.status).toBe(400);
      expect(await readError(junk)).toBe("bad_request");
      expect(participantNames(await readStory(ana, storyId))).toEqual([nameInTest("Ana")]);
    });

    it("tells the room about the new version", async () => {
      const { storyId, as } = await storyWith([nameInTest("Ben")]);
      const ana = as(nameInTest("Ana"));
      const ben = as(nameInTest("Ben"));
      const notified: number[] = [];
      const env = {
        DB: testEnv.env.DB,
        STORY_ROOM: {
          getByName: () => ({
            notify: (message: { version: number }) => {
              notified.push(message.version);
              return Promise.resolve();
            },
          }),
        },
      };
      const before = (await readStory(ana, storyId)).turn.version;

      const response = await ben.post(`/api/stories/${storyId}/leave`, {}, { env });
      await Promise.all(ben.backgroundWork);

      expect(response.status).toBe(204);
      expect(notified).toEqual([before + 1]);
    });
  });

  describe("POST /api/stories/:storyId/rejoin", () => {
    it("puts a writer back at the end of the turn order under their old name", async () => {
      const { storyId, as } = await storyWith([nameInTest("Ben"), nameInTest("Cal")]);
      const ana = as(nameInTest("Ana"));
      const ben = as(nameInTest("Ben"));
      await leave(ben, storyId);
      const before = await readStory(ana, storyId);

      const response = await rejoin(ben, storyId);
      const after = await readStory(ben, storyId);

      expect(response.status).toBe(204);
      expect(participantNames(after)).toEqual([
        nameInTest("Ana"),
        nameInTest("Cal"),
        nameInTest("Ben"),
      ]);
      expect(after.me).toBe(after.participants[2]?.id);
      expect(after.turn).toEqual({ ...before.turn, version: before.turn.version + 1 });
    });

    it("keeps a story waiting when the one who wrote last comes back", async () => {
      const { storyId, as } = await storyWith([nameInTest("Ben")]);
      const ana = as(nameInTest("Ana"));
      const ben = as(nameInTest("Ben"));
      await leave(ben, storyId);
      await leave(ana, storyId);

      const response = await rejoin(ana, storyId);
      const view = await readStory(ana, storyId);

      expect(response.status).toBe(204);
      expect(participantNames(view)).toEqual([nameInTest("Ana")]);
      expect(view.turn.holderId).toBeNull();
    });

    it("refuses a rejoin from someone in the story, a stranger, an unknown story and a body with anything in it", async () => {
      const { storyId, as } = await storyWith([nameInTest("Ben")]);
      const ana = as(nameInTest("Ana"));
      const ben = as(nameInTest("Ben"));
      await leave(ben, storyId);

      const inStory = await rejoin(ana, storyId);
      const stranger = await rejoin(newBrowser(), storyId);
      const unknown = await rejoin(ben, "zzzzz");
      const junk = await ben.post(`/api/stories/${storyId}/rejoin`, { name: nameInTest("Ben") });

      expect(inStory.status).toBe(409);
      expect(await readError(inStory)).toBe("already_joined");
      expect(stranger.status).toBe(403);
      expect(await readError(stranger)).toBe("not_participant");
      expect(unknown.status).toBe(404);
      expect(junk.status).toBe(400);
    });
  });
});

function leave(browser: Browser, storyId: string): Promise<Response> {
  return browser.post(`/api/stories/${storyId}/leave`, {});
}

function rejoin(browser: Browser, storyId: string): Promise<Response> {
  return browser.post(`/api/stories/${storyId}/rejoin`, {});
}

function participantNames(view: { participants: { displayName: string }[] }): string[] {
  return view.participants.map((participant) => participant.displayName);
}

describe("the participant cap", () => {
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

  // Ana creates the story; joiners "P1 <storyId>", "P2 <storyId>", ... are written straight to D1 (one batch, as if
  // each had joined in turn) until it holds `count` participants. Fifty HTTP joins per test made
  // every mutant run in Stryker slow.
  async function storyWithParticipants(count: number): Promise<{ ana: Browser; storyId: string }> {
    clock.now = T0;
    const ana = newBrowser();
    const storyId = await createStory(ana);
    const db = testEnv.env.DB;
    const joiners = Array.from({ length: count - 1 }, (_, index) => index + 1);
    await db.batch([
      ...joiners.map((position) =>
        db
          .prepare(
            `INSERT INTO users (id, browser_token_hash, display_name, display_name_key, created_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .bind(
            `${storyId}-${String(position)}`,
            `${storyId}-${String(position)}`,
            `P${String(position)} ${storyId}`,
            `p${String(position)} ${storyId}`,
            T0,
          ),
      ),
      ...joiners.map((position) =>
        db
          .prepare(
            `INSERT INTO participants (id, story_id, position, user_id, joined_at, display_name,
               display_name_key) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            `${storyId}-${String(position)}`,
            storyId,
            position,
            `${storyId}-${String(position)}`,
            T0,
            `Writer ${String(position)}`,
            `writer ${String(position)}`,
          ),
      ),
      // The first joiner took the turn and every join bumped the version.
      db
        .prepare(
          `UPDATE stories SET current_position = 1, turn_started_at = ?, turn_version = ?
           WHERE id = ? AND ? > 1`,
        )
        .bind(T0, count - 1, storyId, count),
    ]);

    return { ana, storyId };
  }

  // The 51st join is sent on the full story with a recording room, so one story also proves the
  // refusal writes nothing and notifies no one.
  it("lets the 50th join and refuses the 51st with 409 story_full", async () => {
    const { ana, storyId } = await storyWithParticipants(MAX_PARTICIPANTS - 1);

    const last = await accepting(newBrowser());
    const fiftieth = await last.post(joinPath(storyId), {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      displayName: nameInTest("Last"),
    });

    expect(fiftieth.status).toBe(201);
    const full = await readStory(ana, storyId);
    expect(full.participants).toHaveLength(MAX_PARTICIPANTS);
    expect(full.turn.holderId).toBe(full.participants[1]?.id);

    const notified: number[] = [];
    const env = {
      DB: testEnv.env.DB,
      STORY_ROOM: {
        getByName: () => ({
          notify: (message: { version: number }) => {
            notified.push(message.version);
            return Promise.resolve();
          },
        }),
      },
    };
    const late = await accepting(newBrowser());

    const fiftyFirst = await late.post(
      joinPath(storyId),
      { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION, displayName: nameInTest("Late") },
      { env },
    );

    expect(fiftyFirst.status).toBe(409);
    expect(await readError(fiftyFirst)).toBe("story_full");
    expect(await readStory(ana, storyId)).toEqual(full);
    expect(notified).toEqual([]);
    expect(late.backgroundWork).toEqual([]);
  });

  it("does not count a participant who has left toward the cap", async () => {
    const { ana, storyId } = await storyWithParticipants(MAX_PARTICIPANTS);
    await testEnv.env.DB.prepare("UPDATE participants SET left_at = ? WHERE id = ?")
      .bind(T0, `${storyId}-2`)
      .run();

    const newcomer = await accepting(newBrowser());
    const response = await newcomer.post(joinPath(storyId), {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      displayName: nameInTest("Newcomer"),
    });

    expect(response.status).toBe(201);
    expect((await readStory(ana, storyId)).participants).toHaveLength(MAX_PARTICIPANTS);
  });

  // Both rejoins pass the check before the write, so the loser's story_full can only come from the
  // re-read after its write is refused.
  it("lets only one of two rejoins at 49 take the last place; the other gets story_full", async () => {
    const { ana, storyId } = await storyWithParticipants(MAX_PARTICIPANTS);
    await ana.post(`/api/stories/${storyId}/leave`, {});
    const newcomer = newBrowser();
    await joinStory(newcomer, storyId, nameInTest("Newcomer"));
    await newcomer.post(`/api/stories/${storyId}/leave`, {});
    const gate = { env: { DB: gateLoads(testEnv.env.DB, 2) } };

    const { statuses, errors } = await raced([
      () => ana.post(`/api/stories/${storyId}/rejoin`, {}, gate),
      () => newcomer.post(`/api/stories/${storyId}/rejoin`, {}, gate),
    ]);

    expect(statuses).toEqual([204, 409]);
    expect(errors).toEqual(["story_full"]);
    const reads = await Promise.all(
      [ana, newcomer].map((browser) => browser.get(`/api/stories/${storyId}`)),
    );
    expect(reads.map((read) => read.status).toSorted((x, y) => x - y)).toEqual([200, 403]);
  });

  // The turn_version guard already makes the second join lose, so this pins the route-level result
  // of that loss: the batch writes nothing, the re-read says story_full, and the room hears once.
  it("lets only one of two joins at 49 take the last place; the other gets story_full", async () => {
    const { ana, storyId } = await storyWithParticipants(MAX_PARTICIPANTS - 1);
    const before = await readStory(ana, storyId);
    const notified: number[] = [];
    const STORY_ROOM = {
      getByName: () => ({
        notify: (message: { version: number }) => {
          notified.push(message.version);
          return Promise.resolve();
        },
      }),
    };
    const gate = { env: { DB: gateLoads(testEnv.env.DB, 2), STORY_ROOM } };
    const names = [nameInTest("Zed"), nameInTest("Zoe")];
    const browsers = await Promise.all(names.map(() => accepting(newBrowser())));

    const responses = await Promise.all(
      names.map((displayName, index) =>
        (browsers[index] ?? newBrowser()).post(
          joinPath(storyId),
          { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION, displayName },
          gate,
        ),
      ),
    );

    expect(responses.map((response) => response.status).toSorted((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    const winnerIndex = responses.findIndex((response) => response.status === 201);
    const loserIndex = 1 - winnerIndex;
    expect(await readError(responses[loserIndex] ?? new Response())).toBe("story_full");
    const after = await readStory(ana, storyId);
    expect(after.participants).toHaveLength(MAX_PARTICIPANTS);
    expect(after.participants[MAX_PARTICIPANTS - 1]?.displayName).toBe(names[winnerIndex]);
    expect(after.participants.map((p) => p.displayName)).not.toContain(names[loserIndex]);
    expect(after.turn.version).toBe(before.turn.version + 1);
    expect(notified).toEqual([after.turn.version]);
    expect(browsers[loserIndex]?.backgroundWork).toEqual([]);
  });

  describe("addParticipant", () => {
    // The route checks the count first, and the version here is current, so only the SQL count
    // guard stands between this call and a 51st participant. Deleting it fails this test.
    it("refuses a 51st participant and leaves the turn untouched", async () => {
      const { storyId } = await storyWithParticipants(MAX_PARTICIPANTS);
      const loaded = await loadStory(testEnv.env.DB, storyId);
      if (loaded === null) {
        throw new Error("story missing");
      }

      const extraUserId = await insertUser(testEnv.env.DB, "extra-user", "Extra");
      const saved = await addParticipant(testEnv.env.DB, {
        storyId,
        loadedVersion: loaded.state.turnVersion,
        next: { ...newStoryState(), turnVersion: loaded.state.turnVersion + 1 },
        placeLimit: MAX_PARTICIPANTS,
        participant: {
          id: "extra",
          position: MAX_PARTICIPANTS,
          userId: extraUserId,
        },
        displayName: displayNameInput("Extra"),
        joinedAt: T0,
        legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance(extraUserId, storyId, T0),
      });

      expect(saved).toBe(false);
      const rows = await testEnv.env.DB.prepare(
        "SELECT COUNT(*) AS n FROM legal_document_acceptances WHERE user_id = ?",
      )
        .bind(extraUserId)
        .first();
      expect(rows).toEqual({ n: 0 });
      const after = await loadStory(testEnv.env.DB, storyId);
      expect(after?.participants).toHaveLength(MAX_PARTICIPANTS);
      expect(after?.state).toEqual(loaded.state);
    });
  });

  describe("rejoinStory", () => {
    // The route checks the count first, and the version here is current, so only the SQL count
    // guard stands between this call and a 51st writer. Deleting it fails this test.
    it("refuses a 51st writer and leaves the turn untouched", async () => {
      const { storyId } = await storyWithParticipants(MAX_PARTICIPANTS + 1);
      const leaverId = `${storyId}-${String(MAX_PARTICIPANTS)}`;
      await testEnv.env.DB.prepare("UPDATE participants SET left_at = ? WHERE id = ?")
        .bind(T0, leaverId)
        .run();
      const loaded = await loadStory(testEnv.env.DB, storyId);
      if (loaded === null) {
        throw new Error("story missing");
      }

      const saved = await rejoinStory(testEnv.env.DB, {
        storyId,
        loadedVersion: loaded.state.turnVersion,
        next: { ...newStoryState(), turnVersion: loaded.state.turnVersion + 1 },
        placeLimit: MAX_PARTICIPANTS,
        participantId: leaverId,
        position: MAX_PARTICIPANTS + 1,
        legalDocumentAcceptance: null,
      });

      expect(saved).toBe(false);
      expect(await loadStory(testEnv.env.DB, storyId)).toEqual(loaded);
    });
  });
});

function joinPath(storyId: string): string {
  return `/api/stories/${storyId}/participants`;
}

describe("joining a story", () => {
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

  // Ana created the story and Ben joined: Ben holds the turn at version 1.
  async function twoPersonStory(): Promise<{ ana: Browser; ben: Browser; storyId: string }> {
    clock.now = T0;
    const [ana, ben] = [newBrowser(), newBrowser()];
    const storyId = await createStory(ana);
    await joinStory(ben, storyId);

    return { ana, ben, storyId };
  }

  // Ana wrote first, Ben holds from T0 at version 2, Cat is third in the turn order.
  async function threeAtT0() {
    clock.now = T0;
    const [ana, ben, cat] = [newBrowser(), newBrowser(), newBrowser()];
    const storyId = await createStory(ana);
    await joinStory(ben, storyId, nameInTest("Ben"));
    await joinStory(cat, storyId, nameInTest("Cat"));

    return { ana, ben, cat, storyId };
  }

  const turnRow = (storyId: string) =>
    testEnv.env.DB.prepare(
      "SELECT current_position AS p, turn_started_at AS t, turn_version AS v, last_contributor_position AS l FROM stories WHERE id = ?",
    )
      .bind(storyId)
      .first();

  describe("joining", () => {
    // The last screen sends the agreement with the join, so it is recorded only if the join is.
    it("records the terms of service sent with a join, and none when the join is refused", async () => {
      const { ana, storyId } = await twoPersonStory();
      const cat = newBrowser();
      await cat.put("/api/users/me", {});
      const join = (displayName: string | null) =>
        cat.post(`/api/stories/${storyId}/participants`, {
          copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
          termsOfServiceVersion: currentVersion("terms-of-service").version,
          displayName,
        });
      const acceptances = async () => {
        const userId = await userIdOf(testEnv.env.DB, cat);
        const rows = await testEnv.env.DB.prepare(
          "SELECT 1 FROM legal_document_acceptances WHERE user_id = ?",
        )
          .bind(userId)
          .all();

        return rows.results.length;
      };

      expect(await readError(await join(ana.displayName))).toBe("name_taken");
      expect(await acceptances()).toBe(0);
      expect((await join(nameInTest("Cat"))).status).toBe(201);
      expect(await acceptances()).toBe(2);
    });

    it("answers 404 for an unknown story", async () => {
      const response = await newBrowser().post("/api/stories/zzzzz/participants", {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
        displayName: nameInTest("Ben"),
      });

      expect(response.status).toBe(404);
    });

    it("answers 409 already_joined when the browser is already in the story", async () => {
      const { ben, storyId } = await twoPersonStory();

      const response = await ben.post(joinPath(storyId), {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      });

      expect(response.status).toBe(409);
      expect(await readError(response)).toBe("already_joined");
    });

    it("answers 400 invalid_display_name for a blank name", async () => {
      const { storyId } = await twoPersonStory();

      const blank = await accepting(newBrowser());
      const response = await blank.post(joinPath(storyId), {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
        displayName: "   ",
      });

      expect(response.status).toBe(400);
      expect(await readError(response)).toBe("invalid_display_name");
    });

    // A rename doesn't move the turn version, so only the write's own test of the name can refuse it.
    it("answers 409 name_taken when the name is taken between the check and the write", async () => {
      const { ana, storyId } = await twoPersonStory();
      const anaId = await userIdOf(testEnv.env.DB, ana);
      const name = nameInTest("Dee");
      const env = {
        DB: beforeWrite(testEnv.env.DB, () =>
          renameUser(testEnv.env.DB, anaId, displayNameInput(name, "all_stories")),
        ),
      };

      const dee = await accepting(newBrowser());
      const response = await dee.post(
        joinPath(storyId),
        { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION, displayName: name },
        { env },
      );

      expect(response.status).toBe(409);
      expect(await readError(response)).toBe("name_taken");
      expect((await readStory(ana, storyId)).participants).toHaveLength(2);
    });

    // A store app from before names belonged to stories sends no name for someone who has one, and
    // has no screen for a name that is taken. It must still get them in.
    it("numbers the default name of a client that sends none, in this story only", async () => {
      const { ana, storyId } = await twoPersonStory();
      const name = nameInTest("Dee");
      const dee = newBrowser();
      const own = await createStory(dee, name);
      await joinStory(newBrowser(), storyId, name);

      const response = await dee.post(joinPath(storyId), {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      });

      expect(response.status).toBe(201);
      expect(participantNames(await readStory(ana, storyId))).toContain(`${name} 2`);
      expect(participantNames(await readStory(dee, own))).toEqual([name]);
    });

    it("refuses a returning person's taken name, and takes their new one where they ask", async () => {
      const { ana, storyId } = await twoPersonStory();
      const old = nameInTest("Dee");
      const dee = newBrowser();
      const own = await createStory(dee, old);
      await joinStory(newBrowser(), own, nameInTest("Dot"));
      const taken = await createStory(newBrowser(), nameInTest("Dot"));
      clock.now = T0 + 1;
      await joinStory(dee, taken, old);
      await joinStory(newBrowser(), storyId, old);
      const join = (displayName: string) =>
        dee.post(joinPath(storyId), {
          copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
          displayName,
          useDisplayNameIn: "all_stories",
        });

      const refused = await join(old);
      expect([refused.status, await readError(refused)]).toEqual([409, "name_taken"]);

      const joined = await join(nameInTest("Dot"));
      expect(joined.status).toBe(201);
      const { storiesWithNameTaken } = joinResponseSchema.parse(await joined.json());
      expect(storiesWithNameTaken?.map((story) => [story.storyId, story.displayName])).toEqual([
        [taken, old],
        [own, old],
      ]);
      expect(participantNames(await readStory(ana, storyId))).toContain(nameInTest("Dot"));
    });

    it("answers 400 text_not_allowed for a name the content filter refuses, and joins nobody", async () => {
      const { ana, storyId } = await twoPersonStory();
      const cat = await accepting(newBrowser());

      const response = await cat.post(joinPath(storyId), {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
        displayName: `${nameInTest("Cat")} ${REFUSED_WORD}`,
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "text_not_allowed", field: "displayName" });
      expect((await readStory(ana, storyId)).participants).toHaveLength(2);
      expect(await (await cat.get("/api/users/me")).json()).toMatchObject({ displayName: null });
    });
  });

  it("saves a join over two expired windows, from the version it loaded", async () => {
    const { storyId } = await threeAtT0();

    clock.now = T0 + 2 * TURN_WINDOW_MS + 5;
    const dee = await accepting(newBrowser());
    const response = await dee.post(`/api/stories/${storyId}/participants`, {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      displayName: nameInTest("Dee"),
    });

    expect(response.status).toBe(201);
    expect(await turnRow(storyId)).toEqual({ p: 1, t: T0 + 2 * TURN_WINDOW_MS, v: 5, l: 0 });
    const count = await testEnv.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM participants WHERE story_id = ?",
    )
      .bind(storyId)
      .first();
    expect(count).toEqual({ n: 4 });
  });
});

interface Story {
  storyId: string;
  as: (name: string) => Browser;
}

async function raced(
  requests: (() => Promise<Response>)[],
): Promise<{ statuses: number[]; errors: string[] }> {
  const responses = await Promise.all(requests.map((request) => request()));
  const failures = responses.filter(
    (response) => response.status !== 204 && response.status !== 201,
  );

  return {
    statuses: responses.map((response) => response.status).toSorted((a, b) => a - b),
    errors: await Promise.all(failures.map(readError)),
  };
}

// Every race below holds all requests at the story load until each has loaded, so they all
// write against the same stored version. Exactly one write may win; the rest are refused, except a
// join that sends no name, which is tried once more.
describe("concurrent writes to one story", () => {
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

  // Ana creates the story, then each name joins in order.
  async function storyWith(names: string[]): Promise<Story> {
    clock.now = T0;
    const ana = newBrowser();
    const storyId = await createStory(ana);
    const browsers = new Map<string, Browser>([[nameInTest("Ana"), ana]]);
    for (const name of names) {
      const browser = newBrowser();
      await joinStory(browser, storyId, name);
      browsers.set(name, browser);
    }

    return {
      storyId,
      as: (name) => {
        const browser = browsers.get(name);
        if (browser === undefined) {
          throw new Error(`${name} is not in the story`);
        }

        return browser;
      },
    };
  }

  const gated = (requests: number) => ({ env: { DB: gateLoads(testEnv.env.DB, requests) } });

  // The rejoin round pins that a refused rejoin write answers stale_turn while there is room.
  it("lets one of two leaves, then one of two rejoins, from the same browser win", async () => {
    const { as, storyId } = await storyWith([nameInTest("Ben"), nameInTest("Cat")]);
    const [ben, cat] = [as(nameInTest("Ben")), as(nameInTest("Cat"))];
    const gate = gated(2);
    const send = () => ben.post(`/api/stories/${storyId}/leave`, {}, gate);

    const { statuses, errors } = await raced([send, send]);

    expect(statuses).toEqual([204, 409]);
    expect(errors).toEqual(["stale_turn"]);
    expect((await readStory(cat, storyId)).turn.version).toBe(3);

    const rejoinGate = gated(2);
    const sendRejoin = () => ben.post(`/api/stories/${storyId}/rejoin`, {}, rejoinGate);

    const rejoins = await raced([sendRejoin, sendRejoin]);

    expect(rejoins.statuses).toEqual([204, 409]);
    expect(rejoins.errors).toEqual(["stale_turn"]);
    expect((await readStory(cat, storyId)).turn.version).toBe(4);
  });

  it("lets one of a leave and a join win", async () => {
    const { as, storyId } = await storyWith([nameInTest("Ben"), nameInTest("Cat")]);
    const cat = as(nameInTest("Cat"));
    const dee = await accepting(newBrowser());
    const gate = gated(2);

    const { statuses, errors } = await raced([
      () => cat.post(`/api/stories/${storyId}/leave`, {}, gate),
      () =>
        dee.post(
          `/api/stories/${storyId}/participants`,
          { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION, displayName: nameInTest("Dee") },
          gate,
        ),
    ]);

    expect(statuses.filter((status) => status === 409)).toHaveLength(1);
    expect(errors).toEqual(["stale_turn"]);
  });

  // A store app from before names belonged to stories sends none, and can't be told to pick another.
  it("gets in both of two joins that send no name and have one default name", async () => {
    const { as, storyId } = await storyWith([nameInTest("Ben")]);
    const ana = as(nameInTest("Ana"));
    const name = nameInTest("Dee");
    const joiners = await Promise.all(
      [newBrowser(), newBrowser()].map(async (browser) => {
        await createStory(browser, name);
        return browser;
      }),
    );
    const gate = gated(2);
    const join = { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION };

    const { statuses } = await raced(
      joiners.map(
        (browser) => () => browser.post(`/api/stories/${storyId}/participants`, join, gate),
      ),
    );

    expect(statuses).toEqual([201, 201]);
    expect(participantNames(await readStory(ana, storyId))).toEqual(
      expect.arrayContaining([name, `${name} 2`]),
    );
  });

  it("answers stale_turn to a join with no name that loses its write twice", async () => {
    const { as, storyId } = await storyWith([nameInTest("Ben")]);
    const ana = as(nameInTest("Ana"));
    const dee = newBrowser();
    await createStory(dee, nameInTest("Dee"));
    const firstLost = beforeWrite(testEnv.env.DB, () =>
      joinStory(newBrowser(), storyId, nameInTest("Cat")),
    );
    const bothLost = beforeWrite(
      firstLost,
      () => joinStory(newBrowser(), storyId, nameInTest("Eve")),
      { loads: 3 },
    );

    const response = await dee.post(
      `/api/stories/${storyId}/participants`,
      { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION },
      { env: { DB: bothLost } },
    );

    expect([response.status, await readError(response)]).toEqual([409, "stale_turn"]);
    expect((await readStory(ana, storyId)).participants).toHaveLength(4);
  });

  it("lets one of two joins with one name win, and tells the other it is taken", async () => {
    const { storyId } = await storyWith([nameInTest("Ben")]);
    const joiners = await Promise.all([accepting(newBrowser()), accepting(newBrowser())]);
    const gate = gated(2);
    const join = {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      displayName: nameInTest("Dee"),
    };

    const { statuses, errors } = await raced(
      joiners.map(
        (browser) => () => browser.post(`/api/stories/${storyId}/participants`, join, gate),
      ),
    );

    expect(statuses).toEqual([201, 409]);
    expect(errors).toEqual(["name_taken"]);
  });

  it("lets one of several joins win, and adds no participant for the losers", async () => {
    const { as, storyId } = await storyWith([nameInTest("Ben")]);
    const ana = as(nameInTest("Ana"));
    const joiners = await Promise.all(
      [nameInTest("Cat"), nameInTest("Dee"), nameInTest("Eve")].map(async (name) => ({
        name,
        browser: await accepting(newBrowser()),
      })),
    );
    const gate = gated(3);

    const { statuses, errors } = await raced(
      joiners.map(
        ({ name, browser }) =>
          () =>
            browser.post(
              `/api/stories/${storyId}/participants`,
              { copyrightTermsVersion: COPYRIGHT_TERMS_VERSION, displayName: name },
              gate,
            ),
      ),
    );

    expect(statuses).toEqual([201, 409, 409]);
    expect(errors).toEqual(["stale_turn", "stale_turn"]);
    const view = await readStory(ana, storyId);
    expect(view.participants).toHaveLength(3);
    expect(view.turn.version).toBe(2);
  });

  it("keeps the story consistent when joins race without a gate", async () => {
    const { as, storyId } = await storyWith([nameInTest("Ben")]);
    const ana = as(nameInTest("Ana"));
    const names = [
      nameInTest("Cat"),
      nameInTest("Dee"),
      nameInTest("Eve"),
      nameInTest("Fay"),
      nameInTest("Gus"),
      nameInTest("Hal"),
    ];

    const joiners = await Promise.all(
      names.map(async (name) => ({ name, browser: await accepting(newBrowser()) })),
    );

    const { statuses } = await raced(
      joiners.map(
        ({ name, browser }) =>
          () =>
            browser.post(`/api/stories/${storyId}/participants`, {
              copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
              displayName: name,
            }),
      ),
    );

    const wins = statuses.filter((status) => status === 201).length;
    expect(wins).toBeGreaterThanOrEqual(1);
    expect(statuses.every((status) => status === 201 || status === 409)).toBe(true);
    const positions = await testEnv.env.DB.prepare(
      "SELECT position FROM participants WHERE story_id = ? ORDER BY position",
    )
      .bind(storyId)
      .all();
    expect(positions.results.map((row) => row["position"])).toEqual(
      Array.from({ length: 2 + wins }, (_, index) => index),
    );
    expect((await readStory(ana, storyId)).turn.version).toBe(1 + wins);
  });
});
