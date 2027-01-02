import { currentVersion } from "../../shared/legalDocuments";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_BODY_BYTES } from "../config";
import {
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
  nameInTest,
  accepting,
  COPYRIGHT_TERMS_VERSION,
  REFUSED_WORD,
} from "../testing/browser";
import { beforeWrite } from "../testing/gatedDb";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import {
  createPassageResponseSchema,
  createStoryResponseSchema,
  joinResponseSchema,
  myStoriesResponseSchema,
  type MyStoriesResponse,
  type StorySummary,
} from "../../shared/api";
import { TURN_WINDOW_MS } from "../../shared/validation";
import { app as defaultApp } from "../app";
import { hashBrowserToken } from "../http/cookies";
import { userIdOf } from "../testing/users";

// A start with everything the last screen sends: the terms, and an ID to send it again with.
const startBody = (overrides: object = {}) => ({
  copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
  termsOfServiceVersion: currentVersion("terms-of-service").version,
  requestId: crypto.randomUUID(),
  displayName: nameInTest("Ana"),
  opening: "Once upon a time.",
  ...overrides,
});

describe("story journeys", () => {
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

  // Pins that both of a create's texts are filtered, ahead of every write.
  it("refuses an opening or a display name the content filter refuses, and writes nothing", async () => {
    const ana = await accepting(newBrowser());
    const create = (opening: string, displayName: string) =>
      ana.post("/api/stories", {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
        displayName,
        opening,
      });

    const opening = await create(`A ${REFUSED_WORD}.`, nameInTest("Ana"));
    const name = await create("Once upon a time.", `${nameInTest("Ana")} ${REFUSED_WORD}`);

    expect([opening.status, name.status]).toEqual([400, 400]);
    expect(await opening.json()).toEqual({
      error: "text_not_allowed",
      field: "opening",
      words: `${REFUSED_WORD}.`,
    });
    expect(await name.json()).toEqual({ error: "text_not_allowed", field: "displayName" });
    expect(await (await ana.get("/api/stories")).json()).toEqual({ stories: [], nextCursor: null });
    expect(await (await ana.get("/api/users/me")).json()).toMatchObject({ displayName: null });
  });

  async function newUser(): Promise<Browser> {
    const browser = newBrowser();
    await browser.put("/api/users/me", {});

    return browser;
  }

  // Everything a start writes, for one browser's user.
  const startedBy = async (browser: Browser) => {
    const userId = await userIdOf(testEnv.env.DB, browser);
    const count = async (sql: string) =>
      (await testEnv.env.DB.prepare(sql).bind(userId).all()).results.length;

    return [
      await count("SELECT 1 FROM participants WHERE user_id = ?"),
      await count("SELECT 1 FROM passages WHERE author_id = ?"),
      await count("SELECT 1 FROM legal_document_acceptances WHERE user_id = ?"),
    ];
  };

  it("answers a start sent again with the story it made, and makes no other", async () => {
    const ana = await newUser();
    const body = startBody({ useDisplayNameIn: "all_stories" });

    const first = await ana.post("/api/stories", body);
    const repeat = await ana.post("/api/stories", body);

    expect([first.status, repeat.status]).toEqual([201, 201]);
    expect(await repeat.json()).toEqual(await first.json());
    expect(repeat.headers.get("Location")).toBe(first.headers.get("Location"));
    // One participant, one passage, and a yes to each of the terms of service and copyright terms.
    expect(await startedBy(ana)).toEqual([1, 1, 2]);
  });

  // The two are told apart only by the unique index: a start has no turn version to lose.
  it("answers both of two copies of a start with one story", async () => {
    const ana = await newUser();
    const body = startBody();
    let twin: Response | undefined;
    const db = beforeWrite(
      testEnv.env.DB,
      async () => {
        twin = await ana.post("/api/stories", body);
      },
      { loads: 0 },
    );

    const response = await ana.post("/api/stories", body, { env: { ...testEnv.env, DB: db } });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(await twin?.json());
    expect(await startedBy(ana)).toEqual([1, 1, 2]);
  });

  it("records no acceptance of the terms of service for a refused start", async () => {
    const ana = await newUser();
    const old = currentVersion("terms-of-service").version - 1;

    const refused = await ana.post("/api/stories", startBody({ opening: `A ${REFUSED_WORD}.` }));
    const stale = await ana.post("/api/stories", startBody({ termsOfServiceVersion: old }));

    expect(await readError(refused)).toBe("text_not_allowed");
    expect(await readError(stale)).toBe("legal_document_acceptance_missing");
    expect(await startedBy(ana)).toEqual([0, 0, 0]);
  });

  it("records the terms of service once, however often they are sent", async () => {
    const ana = await accepting(newBrowser());

    const response = await ana.post("/api/stories", startBody());

    expect(response.status).toBe(201);
    expect(await startedBy(ana)).toEqual([1, 1, 2]);
  });

  it("refuses the terms sent by a request with no user, and creates none", async () => {
    const browser = newBrowser();

    const response = await browser.post("/api/stories", startBody());

    expect(await readError(response)).toBe("legal_document_acceptance_missing");
    expect(browser.cookies.size).toBe(0);
  });

  it("creates a story that waits for a joiner", async () => {
    clock.now = T0;
    const ana = newBrowser();

    const storyId = await createStory(ana, `  ${nameInTest("Ana")}  `, "  Once upon a time.  ");

    expect(storyId).toMatch(/^[a-z0-9]{5}$/);
    const view = await readStory(ana, storyId);
    const [opening] = view.passages;
    expect(view.passages).toHaveLength(1);
    expect(opening).toEqual({
      id: opening?.id,
      authorId: view.participants[0]?.userId,
      authorName: nameInTest("Ana"),
      text: "Once upon a time.",
      startsParagraph: true,
      createdAt: T0,
    });
    expect(opening?.id).not.toBe("");
    expect(view.participants).toEqual([
      { id: view.me, userId: opening?.authorId, displayName: nameInTest("Ana") },
    ]);
    expect(view.turn).toEqual({ holderId: null, endsAt: null, version: 0 });
  });

  it("points a Location header at the story and the participant it creates", async () => {
    clock.now = T0;
    const ana = await accepting(newBrowser());
    const ben = await accepting(newBrowser());

    const created = await ana.post("/api/stories", {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      displayName: nameInTest("Ana"),
      opening: "Once.",
    });
    const { storyId } = createStoryResponseSchema.parse(await created.json());
    const joined = await ben.post(`/api/stories/${storyId}/participants`, {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      displayName: nameInTest("Ben"),
    });
    const { participantId } = joinResponseSchema.parse(await joined.json());

    expect(created.headers.get("Location")).toBe(`/api/stories/${storyId}`);
    expect(joined.headers.get("Location")).toBe(
      `/api/stories/${storyId}/participants/${participantId}`,
    );
  });

  it("gives the turn to the first joiner, sends it back after they write, and keeps startsParagraph as sent", async () => {
    clock.now = T0;
    const ana = newBrowser();
    const ben = newBrowser();
    const storyId = await createStory(ana, nameInTest("Ana"));

    const benId = await joinStory(ben, storyId, nameInTest("Ben"));

    const joined = await readStory(ben, storyId);
    expect(joined.me).toBe(benId);
    expect(joined.participants.map((p) => p.displayName)).toEqual([
      nameInTest("Ana"),
      nameInTest("Ben"),
    ]);
    expect(joined.turn).toEqual({
      holderId: benId,
      holderIsWriting: false,
      endsAt: T0 + TURN_WINDOW_MS,
      version: 1,
    });

    clock.now = T0 + 1000;
    const written = await ben.post(`/api/stories/${storyId}/passages`, {
      text: " And then Ben wrote. ",
      turnVersion: 1,
      startsParagraph: false,
    });

    expect(written.status).toBe(201);
    const { passageId } = createPassageResponseSchema.parse(await written.json());
    expect(written.headers.get("Location")).toBe(`/api/stories/${storyId}/passages/${passageId}`);
    const after = await readStory(ana, storyId);
    expect(
      after.passages.map((c) => [c.authorName, c.text, c.startsParagraph, c.createdAt]),
    ).toEqual([
      [nameInTest("Ana"), "Once upon a time.", true, T0],
      [nameInTest("Ben"), "And then Ben wrote.", false, T0 + 1000],
    ]);
    expect(after.passages.at(-1)?.id).toBe(passageId);
    expect(after.turn).toEqual({
      holderId: after.participants[0]?.id,
      holderIsWriting: false,
      endsAt: T0 + 1000 + TURN_WINDOW_MS,
      version: 2,
    });

    clock.now = T0 + 2000;
    const paragraph = await ana.post(`/api/stories/${storyId}/passages`, {
      text: "A new beginning.",
      turnVersion: 2,
      startsParagraph: true,
    });

    expect(paragraph.status).toBe(201);
    const view = await readStory(ben, storyId);
    expect(view.passages.map((c) => c.startsParagraph)).toEqual([true, false, true]);
  });

  it("shows an expired turn on the next holder without writing anything", async () => {
    clock.now = T0;
    const [ana, ben, cat] = [newBrowser(), newBrowser(), newBrowser()];
    const storyId = await createStory(ana);
    const benId = await joinStory(ben, storyId, nameInTest("Ben"));
    const catId = await joinStory(cat, storyId, nameInTest("Cat"));
    expect((await readStory(ana, storyId)).turn.holderId).toBe(benId);
    const before = await testEnv.env.DB.prepare("SELECT * FROM stories WHERE id = ?")
      .bind(storyId)
      .first();

    clock.now = T0 + TURN_WINDOW_MS;
    expect((await readStory(ana, storyId)).turn).toEqual({
      holderId: catId,
      holderIsWriting: false,
      endsAt: T0 + 2 * TURN_WINDOW_MS,
      version: 3,
    });
    const after = await testEnv.env.DB.prepare("SELECT * FROM stories WHERE id = ?")
      .bind(storyId)
      .first();
    expect(after).toEqual(before);
  });

  it("looks a story up whatever the case of the ID in the URL", async () => {
    const ana = newBrowser();
    const storyId = await createStory(ana);

    const response = await ana.get(`/api/stories/${storyId.toUpperCase()}`);

    expect(response.status).toBe(200);
  });

  it("lets one browser start several stories under one cookie", async () => {
    const ana = newBrowser();
    await createStory(ana);
    const token = ana.cookies.get("andthen_bt");

    const second = await createStory(ana, nameInTest("Ana"), "Another one.");

    expect(ana.cookies.get("andthen_bt")).toBe(token);
    expect((await readStory(ana, second)).participants).toHaveLength(1);
  });
});

describe("story IDs", () => {
  let testEnv: TestEnv;

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  it("retries with a new ID when one is taken", async () => {
    const ids = ["taken", "taken", "fresh"];
    const app = createTestApp({ now: T0 }, () => ids.shift() ?? "never");
    const first = await createStory(createBrowser(app, testEnv.env));
    const second = createBrowser(app, testEnv.env);

    const storyId = await createStory(second, nameInTest("Ben"));

    expect(first).toBe("taken");
    expect(storyId).toBe("fresh");
    expect((await readStory(second, "fresh")).participants).toHaveLength(1);
    expect(ids).toEqual([]);
  });

  it("fails with a 500 and writes nothing when every ID is taken", async () => {
    await createStory(
      createBrowser(
        createTestApp({ now: T0 }, () => "full0"),
        testEnv.env,
      ),
    );
    const app = createTestApp({ now: T0 }, () => "full0");
    const zed = await accepting(createBrowser(app, testEnv.env));
    const response = await zed.post("/api/stories", {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      displayName: nameInTest("Zed"),
      opening: "Hi.",
    });

    expect(response.status).toBe(500);
    const count = await testEnv.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM users WHERE display_name = ?",
    )
      .bind(nameInTest("Zed"))
      .first();
    expect(count).toEqual({ n: 0 });
  });

  it("fails with a 500, without retrying, on any other write error", async () => {
    let asked = 0;
    const app = createTestApp({ now: T0 }, () => {
      asked += 1;
      return "toolong";
    });

    const zed = await accepting(createBrowser(app, testEnv.env));
    const response = await zed.post("/api/stories", {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      displayName: nameInTest("Zed"),
      opening: "Hi.",
    });

    expect(response.status).toBe(500);
    expect(await readError(response)).toBe("internal_error");
    expect(asked).toBe(1);
  });
});

describe("cookies", () => {
  let testEnv: TestEnv;

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  it("gives an anonymous first write a device token cookie", async () => {
    const browser = createBrowser(createTestApp({ now: T0 }), testEnv.env);

    const response = await browser.post("/api/users/me/legal-document-acceptances", {
      legalDocumentId: "terms-of-service",
      version: currentVersion("terms-of-service").version,
    });

    const cookie = response.headers.get("Set-Cookie") ?? "";
    expect(cookie).toMatch(/^andthen_bt=[0-9a-f]{64};/);
    expect(cookie).toContain("HttpOnly");
  });

  it("stores only the SHA-256 hash of the token", async () => {
    const browser = createBrowser(createTestApp({ now: T0 }), testEnv.env);
    const storyId = await createStory(browser);
    const token = browser.cookies.get("andthen_bt") ?? "";
    const expected = await hashBrowserToken(token);

    const row = await testEnv.env.DB.prepare(
      `SELECT u.browser_token_hash AS hash FROM participants p JOIN users u ON u.id = p.user_id
       WHERE p.story_id = ?`,
    )
      .bind(storyId)
      .first();

    expect(row).toEqual({ hash: expected });
  });
});

describe("the default app", () => {
  let testEnv: TestEnv;

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  it("uses the real clock and random story IDs", async () => {
    const before = Date.now();
    const ana = createBrowser(defaultApp, testEnv.env);
    const other = createBrowser(defaultApp, testEnv.env);

    const first = await createStory(ana);
    const second = await createStory(other, nameInTest("Ben"));

    const view = await readStory(ana, first);
    expect(view.passages[0]?.createdAt).toBeGreaterThanOrEqual(before);
    expect(view.passages[0]?.createdAt).toBeLessThanOrEqual(Date.now());
    expect(first).not.toBe(second);
    expect(first).toMatch(/^[a-z0-9]{5}$/);
  });
});

describe("GET /api/stories", () => {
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
  const countUsers = () => testEnv.env.DB.prepare("SELECT COUNT(*) AS n FROM users").first("n");

  it("is empty for a browser with no cookie, and issues none", async () => {
    clock.now = T0;
    const stranger = newBrowser();

    const before = await countUsers();

    expect(await listStories(stranger)).toEqual([]);
    expect(stranger.cookies.size).toBe(0);
    expect(await countUsers()).toBe(before);
  });

  // One story walked through its steps. SQL builds each caller's own view (myPosition, who holds
  // the turn, the writer count), and the clock reaches the expiry applied to the list.
  it("shows a started story as waiting, then each caller's view once a writer joins, then an expired turn", async () => {
    clock.now = T0;
    const ana = newBrowser();
    const ben = newBrowser();
    const storyId = await createStory(ana, nameInTest("Ana"), "The bell rang once.");

    expect(await listStories(ana)).toEqual([
      {
        id: storyId,
        opening: "The bell rang once.",
        openingAuthorId: await userIdOf(testEnv.env.DB, ana),
        openingIsMine: true,
        holderName: null,
        isMyTurn: false,
        endsAt: null,
        writerCount: 1,
      },
    ]);

    await joinStory(ben, storyId, nameInTest("Ben"));
    const [forAna] = await listStories(ana);
    const [forBen] = await listStories(ben);

    expect(forAna).toMatchObject({
      holderName: nameInTest("Ben"),
      isMyTurn: false,
      writerCount: 2,
    });
    expect(forBen).toMatchObject({ holderName: nameInTest("Ben"), isMyTurn: true, writerCount: 2 });
    expect(forBen?.endsAt).toBe(T0 + TURN_WINDOW_MS);

    clock.now = T0 + TURN_WINDOW_MS;
    const [expiredForBen] = await listStories(ben);

    expect(expiredForBen).toMatchObject({
      holderName: nameInTest("Ben"),
      isMyTurn: true,
      endsAt: T0 + 2 * TURN_WINDOW_MS,
    });
  });

  it("lists only the stories the caller is in", async () => {
    clock.now = T0;
    const ana = newBrowser();
    const ben = newBrowser();
    const first = await createStory(ana);
    const second = await createStory(ana);
    const third = await createStory(ben, nameInTest("Ben"));

    expect((await listStories(ana)).map(({ id }) => id).toSorted()).toEqual(
      [first, second].toSorted(),
    );
    expect((await listStories(ben)).map(({ id }) => id)).toEqual([third]);
  });

  it("drops a story the caller left and brings it back when they rejoin", async () => {
    clock.now = T0;
    const ana = newBrowser();
    const ben = newBrowser();
    const storyId = await createStory(ana);
    await joinStory(ben, storyId, nameInTest("Ben"));

    await ben.post(`/api/stories/${storyId}/leave`, {});
    expect(await listStories(ben)).toEqual([]);
    expect(await listStories(ana)).toMatchObject([{ writerCount: 1, holderName: null }]);

    await ben.post(`/api/stories/${storyId}/rejoin`, {});
    expect(await listStories(ben)).toHaveLength(1);
  });

  it("pages the list with limit and cursor, and ends with a null cursor", async () => {
    clock.now = T0;
    const ana = newBrowser();
    const first = await createStory(ana, nameInTest("Ana"), "First.");
    clock.now = T0 + 1000;
    const second = await createStory(ana, nameInTest("Ana"), "Second.");
    clock.now = T0 + 2000;
    const third = await createStory(ana, nameInTest("Ana"), "Third.");

    const page1 = await listPage(ana, "limit=2");
    const page2 = await listPage(ana, `limit=2&cursor=${page1.nextCursor ?? ""}`);

    expect(page1.stories.map(({ id }) => id)).toEqual([third, second]);
    expect(page1.nextCursor).not.toBeNull();
    expect(page2.stories.map(({ id }) => id)).toEqual([first]);
    expect(page2.nextCursor).toBeNull();
  });

  it.each([
    ["a limit of zero", "limit=0"],
    ["a cursor this API never made", "cursor=not-a-cursor"],
  ])("answers 400 bad_request for %s", async (_name, query) => {
    const response = await newBrowser().get(`/api/stories?${query}`);

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe("bad_request");
  });
});

async function listPage(browser: Browser, query: string): Promise<MyStoriesResponse> {
  const response = await browser.get(`/api/stories?${query}`);
  expect(response.status).toBe(200);

  return myStoriesResponseSchema.parse(await response.json());
}

async function listStories(browser: Browser): Promise<StorySummary[]> {
  const response = await browser.get("/api/stories");
  expect(response.status).toBe(200);

  return myStoriesResponseSchema.parse(await response.json()).stories;
}

describe("story access", () => {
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

  describe("reading a story", () => {
    // Pins that the two snapshots of a read share one lookup of the user.
    it("looks the user up once for a writer's read", async () => {
      const { ben, storyId } = await twoPersonStory();
      let lookups = 0;
      const { DB } = testEnv.env;

      const response = await ben.get(`/api/stories/${storyId}`, {
        env: {
          ...testEnv.env,
          DB: {
            prepare: (query: string) => {
              lookups += query.includes("WHERE browser_token_hash = ?") ? 1 : 0;

              return DB.prepare(query);
            },
            batch: (statements: D1PreparedStatement[]) => DB.batch(statements),
          },
        },
      });

      expect(response.status).toBe(200);
      expect(lookups).toBe(1);
    });

    // Pins the check on the second snapshot: the first one still had Ben in the story.
    it("gives no passage to a writer who leaves while their read is under way", async () => {
      const { ben, storyId } = await twoPersonStory();
      await ben.steps.write(storyId, "Then the tide came in.");
      const DB = beforeWrite(testEnv.env.DB, () => ben.post(`/api/stories/${storyId}/leave`, {}));

      const response = await ben.get(`/api/stories/${storyId}`, {
        env: { ...testEnv.env, DB },
      });

      expect(response.status).toBe(403);
      const text = await response.text();
      expect(text).toContain('"error":"left_story"');
      expect(text).not.toContain("Then the tide came in.");
    });

    it("answers 404 for an unknown story and for text that isn't an ID", async () => {
      const browser = newBrowser();

      for (const id of ["zzzzz", "ab-12"]) {
        const response = await browser.get(`/api/stories/${id}`);

        expect(response.status).toBe(404);
        expect(await readError(response)).toBe("not_found");
      }
    });

    it("rejects an ID that can't be a story ID without touching the database", async () => {
      const response = await app.request(
        "http://localhost/api/stories/ab-12",
        {},
        {
          DB: {
            prepare: () => {
              throw new Error("the database was touched");
            },
          },
        },
      );

      expect(response.status).toBe(404);
    });

    it("answers 403 to a browser with no cookie, one that isn't in the story and a forged cookie, and shows them only the opening and the writers", async () => {
      const { ana, ben, storyId } = await twoPersonStory();
      const { passages } = await readStory(ana, storyId);
      const stranger = newBrowser();
      const outsider = newBrowser();
      await createStory(outsider, nameInTest("Outsider"));
      const forger = newBrowser();
      forger.cookies.set("andthen_bt", "0".repeat(64));

      for (const browser of [stranger, outsider, forger]) {
        const response = await browser.get(`/api/stories/${storyId}`);

        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({
          error: "not_participant",
          opening: "Once upon a time.",
          openingAuthorId: passages[0]?.authorId,
          writerNames: [ana.displayName, ben.displayName],
          passageCount: 1,
          lastPassageId: passages[0]?.id,
          turn: {
            holderName: ben.displayName,
            holderIsWriting: false,
            endsAt: T0 + TURN_WINDOW_MS,
          },
        });
      }
    });
  });

  describe("request guards", () => {
    it("answers 403 forbidden_origin to a foreign or missing Origin on every POST route", async () => {
      const { ben, storyId } = await twoPersonStory();
      const routes: [string, unknown][] = [
        ["/api/stories", { displayName: nameInTest("Zed"), opening: "Hi." }],
        [`/api/stories/${storyId}/participants`, { displayName: nameInTest("Zed") }],
        [
          `/api/stories/${storyId}/passages`,
          { text: "Hi.", turnVersion: 1, startsParagraph: false },
        ],
        [`/api/stories/${storyId}/skip`, { turnVersion: 1 }],
      ];

      for (const [path, body] of routes) {
        for (const origin of ["https://evil.example", "http://localhost:8080", null]) {
          const response = await ben.post(path, body, { origin });

          expect(response.status).toBe(403);
          expect(await readError(response)).toBe("forbidden_origin");
        }
      }
      expect((await readStory(ben, storyId)).passages).toHaveLength(1);
    });

    it("checks the Origin before it reads the body", async () => {
      const response = await newBrowser().post("/api/stories", undefined, {
        origin: "https://evil.example",
        rawBody: "not json",
      });

      expect(response.status).toBe(403);
    });

    it("lets a GET through without an Origin", async () => {
      const { ben, storyId } = await twoPersonStory();

      const response = await ben.get(`/api/stories/${storyId}`);

      expect(response.status).toBe(200);
    });

    it("answers 400 bad_request to a POST that isn't application/json", async () => {
      const body = { displayName: nameInTest("Zed"), opening: "Hi." };

      const response = await newBrowser().post("/api/stories", body, { contentType: "text/plain" });

      expect(response.status).toBe(400);
      expect(await readError(response)).toBe("bad_request");
    });

    it("guards only mutating methods: HEAD and OPTIONS pass without an Origin", async () => {
      for (const method of ["HEAD", "OPTIONS"]) {
        const response = await app.request("http://localhost/api/health", { method }, testEnv.env);

        expect(response.status).not.toBe(403);
      }
    });

    it("answers 403 to other mutating methods without an Origin", async () => {
      for (const method of ["PUT", "PATCH", "DELETE"]) {
        const response = await app.request("http://localhost/api/health", { method }, testEnv.env);

        expect(response.status).toBe(403);
      }
    });

    it("answers 400 bad_request to malformed JSON and to the wrong shape", async () => {
      const { ben, storyId } = await twoPersonStory();
      const attempts: [string, unknown, string | undefined][] = [
        ["/api/stories", undefined, "{nope"],
        ["/api/stories", undefined, ""],
        ["/api/stories", { displayName: nameInTest("Zed") }, undefined],
        ["/api/stories", { displayName: 1, opening: "Hi." }, undefined],
        ["/api/stories", [], undefined],
        [`/api/stories/${storyId}/passages`, { text: "Hi.", turnVersion: 1 }, undefined],
        [
          `/api/stories/${storyId}/passages`,
          { text: "Hi.", turnVersion: 1, startsParagraph: "yes" },
          undefined,
        ],
        [
          `/api/stories/${storyId}/passages`,
          { text: "Hi.", turnVersion: "1", startsParagraph: false },
          undefined,
        ],
        [
          `/api/stories/${storyId}/passages`,
          { text: "Hi.", turnVersion: -1, startsParagraph: false },
          undefined,
        ],
        [
          `/api/stories/${storyId}/passages`,
          { text: "Hi.", turnVersion: 1.5, startsParagraph: false },
          undefined,
        ],
        [`/api/stories/${storyId}/skip`, {}, undefined],
        [`/api/stories/${storyId}/participants`, { displayName: 1 }, undefined],
      ];

      for (const [path, body, rawBody] of attempts) {
        const response = await ben.post(path, body, rawBody === undefined ? {} : { rawBody });

        expect(response.status).toBe(400);
        expect(await readError(response)).toBe("bad_request");
      }
    });

    it("answers 413 to a body over the size cap, and accepts one exactly at it", async () => {
      const displayName = newDisplayName();
      const fields = {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
        displayName,
        opening: "Hi.",
      };
      const envelope = JSON.stringify({ ...fields, pad: "" });
      const atCap = JSON.stringify({
        ...fields,
        pad: "p".repeat(MAX_BODY_BYTES - envelope.length),
      });
      expect(new TextEncoder().encode(atCap)).toHaveLength(MAX_BODY_BYTES);

      const accepted = await (
        await accepting(newBrowser())
      ).post("/api/stories", undefined, {
        rawBody: atCap,
      });
      const refused = await newBrowser().post("/api/stories", undefined, { rawBody: `${atCap} ` });

      expect(accepted.status).toBe(201);
      expect(refused.status).toBe(413);
      expect(await readError(refused)).toBe("payload_too_large");
    });

    it("refuses an oversize body before it validates it", async () => {
      const response = await newBrowser().post("/api/stories", {
        displayName: "x".repeat(MAX_BODY_BYTES),
        opening: "Hi.",
      });

      expect(response.status).toBe(413);
      expect(await readError(response)).toBe("payload_too_large");
    });

    it("refuses an oversize body using its Content-Length, without reading it", async () => {
      const response = await app.request(
        "http://localhost/api/stories",
        {
          method: "POST",
          headers: {
            Origin: "http://localhost",
            "Content-Type": "application/json",
            "Content-Length": String(MAX_BODY_BYTES + 1),
          },
          body: "{}",
        },
        testEnv.env,
      );

      expect(response.status).toBe(413);
      expect(await readError(response)).toBe("payload_too_large");
    });
  });

  describe("error and cache headers", () => {
    it("answers an unknown API path with a JSON not_found", async () => {
      const response = await newBrowser().get("/api/nope");

      expect(response.status).toBe(404);
      expect(await readError(response)).toBe("not_found");
    });

    it("sends Cache-Control: no-store on reads, writes and errors", async () => {
      const { ana, ben, storyId } = await twoPersonStory();
      const responses = [
        await ana.get(`/api/stories/${storyId}`),
        await newBrowser().get(`/api/stories/${storyId}`),
        await (
          await accepting(newBrowser())
        ).post(`/api/stories/${storyId}/participants`, {
          copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
          displayName: newDisplayName(),
        }),
        await (
          await accepting(newBrowser())
        ).post("/api/stories", {
          copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
          displayName: nameInTest("Zed"),
          opening: "Hi.",
        }),
        await ben.post(`/api/stories/${storyId}/passages`, {
          text: "Hi.",
          turnVersion: 1,
          startsParagraph: false,
        }),
        await ben.post(`/api/stories/${storyId}/skip`, { turnVersion: 9 }),
        await newBrowser().get("/api/nope"),
        await newBrowser().post("/api/stories", {}, { origin: null }),
      ];

      expect(responses.map((response) => response.headers.get("Cache-Control"))).toEqual(
        responses.map(() => "no-store"),
      );
    });
  });

  describe("creating", () => {
    it("answers 400 for an invalid name or opening, and checks the name first", async () => {
      const cases: [string | undefined, string, string][] = [
        ["", "Hi.", "invalid_display_name"],
        [nameInTest("Ana"), " ", "invalid_passage"],
        ["", "", "invalid_display_name"],
      ];

      for (const [displayName, opening, code] of cases) {
        const browser = await accepting(newBrowser());
        const response = await browser.post("/api/stories", {
          copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
          displayName,
          opening,
        });

        expect(response.status).toBe(400);
        expect(await readError(response)).toBe(code);
      }
    });

    it("uses the default name when none is sent, and a name sent for one story only there", async () => {
      const { ana, storyId } = await twoPersonStory();
      const second = await createStory(ana);

      const third = await ana.post("/api/stories", {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
        displayName: nameInTest("Anna"),
        opening: "Hi.",
      });

      expect(third.status).toBe(201);
      const created = createStoryResponseSchema.parse(await third.json());
      expect(created).toEqual({ storyId: created.storyId });
      const authors = await Promise.all(
        [storyId, second, created.storyId].map(
          async (id) => (await readStory(ana, id)).passages[0]?.authorName,
        ),
      );
      expect(authors).toEqual([ana.displayName, ana.displayName, nameInTest("Anna")]);
      expect(await (await ana.get("/api/users/me")).json()).toMatchObject({
        displayName: ana.displayName,
      });
    });

    it("takes a name sent for every story to the others, and lists those where it is taken", async () => {
      const { ana, ben, storyId } = await twoPersonStory();
      const old = ben.displayName;
      const other = await createStory(ben);

      const response = await ben.post("/api/stories", {
        copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
        displayName: ana.displayName,
        useDisplayNameIn: "all_stories",
        opening: "Hi.",
      });

      expect(response.status).toBe(201);
      const { storiesWithNameTaken } = createStoryResponseSchema.parse(await response.json());
      expect(storiesWithNameTaken?.map((story) => [story.storyId, story.displayName])).toEqual([
        [storyId, old],
      ]);
      expect((await readStory(ben, other)).passages[0]?.authorName).toBe(ana.displayName);
      expect(await (await ben.get("/api/users/me")).json()).toMatchObject({
        displayName: ana.displayName,
      });
    });

    it("answers 404 for an unknown route under a valid story ID", async () => {
      const response = await newBrowser().get("/api/stories/zzzzz/nope");

      expect(response.status).toBe(404);
    });
  });
});
