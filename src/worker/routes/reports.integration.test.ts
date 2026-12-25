import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";

import { createReportResponseSchema, type ReportReason } from "../../shared/api";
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
import { createFakeReportMailer } from "../testing/fakeReportMailer";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { userIdOf } from "../testing/users";

const report = (
  browser: Browser,
  storyId: string,
  passageId: string,
  reason: ReportReason = "copied_work",
) => browser.post(`/api/stories/${storyId}/reports`, { passageId, reason });

const suggestionReport = (browser: Browser, storyId: string, suggestionText: string) =>
  browser.post(`/api/stories/${storyId}/reports`, { suggestionText, reason: "sexual_content" });

async function reportId(response: Response): Promise<string> {
  return createReportResponseSchema.parse(await response.json()).reportId;
}

describe("reporting a passage", () => {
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

  // Ana starts a story and Ben joins it, so each can report what the other wrote.
  async function twoWriters(suffix = "") {
    const ana = newBrowser();
    const ben = newBrowser();
    const storyId = await createStory(ana, nameInTest(`Ana${suffix}`));
    await joinStory(ben, storyId, nameInTest(`Ben${suffix}`));
    const view = await readStory(ben, storyId);
    const [opening] = view.passages;
    if (opening === undefined) {
      throw new Error("A story has an opening");
    }

    return { ana, ben, storyId, passageId: opening.id };
  }

  async function stored(passageId: string) {
    const result = await testEnv.env.DB.prepare(
      `SELECT id, reporter_id AS reporterId, story_id AS storyId, reason, status,
              created_at AS createdAt FROM reports WHERE passage_id = ?`,
    )
      .bind(passageId)
      .all();

    return result.results;
  }

  it("stores a report and answers with where it is", async () => {
    const { ben, storyId, passageId } = await twoWriters();

    const response = await report(ben, storyId, passageId, "sexual_content");
    const id = await reportId(response);

    expect(response.status).toBe(201);
    expect(response.headers.get("Location")).toBe(`/api/stories/${storyId}/reports/${id}`);
    expect(await stored(passageId)).toEqual([
      {
        id,
        reporterId: await userIdOf(testEnv.env.DB, ben),
        storyId,
        reason: "sexual_content",
        status: "open",
        createdAt: T0,
      },
    ]);
  });

  it("answers a repeat with the first report and keeps its reason", async () => {
    const { ben, storyId, passageId } = await twoWriters();
    const first = await report(ben, storyId, passageId, "copied_work");

    const repeat = await report(ben, storyId, passageId, "other");

    expect(repeat.status).toBe(200);
    expect(await reportId(repeat)).toBe(await reportId(first));
    expect(await stored(passageId)).toEqual([expect.objectContaining({ reason: "copied_work" })]);
  });

  it("writes one report for two repeats sent at once", async () => {
    const { ben, storyId, passageId } = await twoWriters();

    const answers = await Promise.all([
      report(ben, storyId, passageId),
      report(ben, storyId, passageId),
    ]);

    expect(answers.map((answer) => answer.status).toSorted((a, b) => a - b)).toEqual([200, 201]);
    expect(await stored(passageId)).toHaveLength(1);
  });

  it("refuses someone who was never in the story", async () => {
    const { storyId, passageId } = await twoWriters();

    const response = await report(newBrowser(), storyId, passageId);

    expect(response.status).toBe(403);
    expect(await readError(response)).toBe("not_participant");
    expect(await stored(passageId)).toEqual([]);
  });

  it("refuses someone who left the story", async () => {
    const { ben, storyId, passageId } = await twoWriters();
    await ben.steps.leave(storyId);

    const response = await report(ben, storyId, passageId);

    expect(response.status).toBe(403);
    expect(await readError(response)).toBe("left_story");
  });

  it("refuses the reporter's own passage", async () => {
    const { ana, storyId, passageId } = await twoWriters();

    const response = await report(ana, storyId, passageId);

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe("bad_request");
    expect(await stored(passageId)).toEqual([]);
  });

  it("does not find a passage of another story", async () => {
    const { ben, storyId } = await twoWriters();
    const { passageId } = await twoWriters("2");

    const response = await report(ben, storyId, passageId);

    expect(response.status).toBe(404);
    expect(await stored(passageId)).toEqual([]);
  });

  it("does not find a removed passage", async () => {
    const { ben, storyId, passageId } = await twoWriters();
    await testEnv.env.DB.prepare("UPDATE passages SET removed_at = 1 WHERE id = ?")
      .bind(passageId)
      .run();

    const response = await report(ben, storyId, passageId);

    expect(response.status).toBe(404);
    expect(await stored(passageId)).toEqual([]);
  });

  it("does not find a story that isn't there", async () => {
    const { ben, passageId } = await twoWriters();

    const response = await report(ben, "zzzzz", passageId);

    expect(response.status).toBe(404);
  });

  it("refuses a reason that isn't one of the five", async () => {
    const { ben, storyId, passageId } = await twoWriters();

    const response = await ben.post(`/api/stories/${storyId}/reports`, {
      passageId,
      reason: "boring",
    });

    expect(response.status).toBe(400);
  });
});

// What was logged about emails; the story room has no runtime here and logs too.
function emailErrors() {
  const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  onTestFinished(() => {
    spy.mockRestore();
  });

  return () => spy.mock.calls.filter(([message]) => message === "Report email not sent");
}

describe("the email for a report", () => {
  let testEnv: TestEnv;
  const clock: Clock = { now: T0 };

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  // Ana starts a story that Ben joins and then reports, in an app that sends through `mailer`.
  async function reportThrough(
    mailer: ReturnType<typeof createFakeReportMailer> | null,
    beforeRepeat: (id: string) => Promise<unknown> = () => Promise.resolve(),
  ) {
    const app = createTestApp(
      clock,
      () => newStoryId(),
      undefined,
      undefined,
      undefined,
      undefined,
      mailer,
    );
    const ana = createBrowser(app, testEnv.env);
    const ben = createBrowser(app, testEnv.env);
    const storyId = await createStory(ana, nameInTest("Ana"), "Secret words of the opening.");
    await joinStory(ben, storyId, nameInTest("Ben"));
    const passageId = (await readStory(ben, storyId)).passages[0]?.id ?? "";

    const first = await report(ben, storyId, passageId);
    const id = await reportId(first);
    await beforeRepeat(id);
    const repeat = await report(ben, storyId, passageId);
    await Promise.all(ben.backgroundWork);

    return { first, repeat, id, storyId, passageId };
  }

  let stories = 0;
  function newStoryId(): string {
    stories += 1;
    return `mail${stories.toString()}`;
  }

  it("is sent once for a report and its repeat", async () => {
    const mailer = createFakeReportMailer();

    const { id, passageId } = await reportThrough(mailer);

    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]?.text).toContain(`pnpm moderate --env local close ${id}`);
    expect(mailer.sent[0]?.text).toContain(`Passage: ${passageId}`);
    expect(mailer.sent[0]?.text).toContain("> Secret words of the opening.");
  });

  it("is not sent again for a repeat of a closed report, which succeeds and adds nothing", async () => {
    const mailer = createFakeReportMailer();
    const { DB } = testEnv.env;

    const { repeat, id, passageId } = await reportThrough(mailer, (firstId) =>
      DB.prepare("UPDATE reports SET status = 'closed' WHERE id = ?").bind(firstId).run(),
    );

    expect(repeat.status).toBe(200);
    expect(await reportId(repeat)).toBe(id);
    const rows = await DB.prepare("SELECT status FROM reports WHERE passage_id = ?")
      .bind(passageId)
      .all();
    expect(rows.results).toEqual([{ status: "closed" }]);
    expect(mailer.sent).toHaveLength(1);
  });

  it("changes nothing for the reporter when it fails, and logs only the code", async () => {
    const mailer = createFakeReportMailer();
    mailer.failure = Object.assign(new Error("Secret words to owner@example.com"), {
      code: "E_SENDER_NOT_VERIFIED",
    });
    const errors = emailErrors();

    const { first, id } = await reportThrough(mailer);

    expect(first.status).toBe(201);
    expect(errors()).toEqual([
      ["Report email not sent", { reportId: id, code: "E_SENDER_NOT_VERIFIED" }],
    ]);
  });

  it("is logged as not configured when there is nothing to send with", async () => {
    const errors = emailErrors();

    const { first, id } = await reportThrough(null);

    expect(first.status).toBe(201);
    expect(errors()).toEqual([["Report email not sent", { reportId: id, code: "not_configured" }]]);
  });
});

describe("reporting a suggestion", () => {
  let testEnv: TestEnv;
  const clock: Clock = { now: T0 };
  const app = createTestApp(clock);
  const mailer = createFakeReportMailer();
  // A story ID of its own, as `app` counts from the start too.
  const mailed = createTestApp(
    clock,
    () => "sgml1",
    undefined,
    undefined,
    undefined,
    undefined,
    mailer,
  );

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  const newBrowser = () => createBrowser(app, testEnv.env);

  async function stored(storyId: string) {
    const result = await testEnv.env.DB.prepare(
      `SELECT passage_id AS passageId, suggestion_text AS suggestionText, status
       FROM reports WHERE story_id = ? ORDER BY created_at, id`,
    )
      .bind(storyId)
      .all();

    return result.results;
  }

  async function storyOf(name: string) {
    const writer = newBrowser();
    const storyId = await createStory(writer, nameInTest(name));

    return { writer, storyId };
  }

  it("stores the text trimmed, and a repeat is a report of its own", async () => {
    const { writer, storyId } = await storyOf("Sug-stored");

    const first = await suggestionReport(writer, storyId, "  A knock.  ");
    const repeat = await suggestionReport(writer, storyId, "A knock.");

    expect([first.status, repeat.status]).toEqual([201, 201]);
    const id = await reportId(first);
    expect(first.headers.get("Location")).toBe(`/api/stories/${storyId}/reports/${id}`);
    expect(await reportId(repeat)).not.toBe(id);
    const row = { passageId: null, suggestionText: "A knock.", status: "open" };
    expect(await stored(storyId)).toEqual([row, row]);
  });

  // The holder of the turn is whoever asked, but the turn may have moved on since.
  it("takes it from a participant who doesn't hold the turn, and from nobody else", async () => {
    const { writer, storyId } = await storyOf("Sug-turn");
    const joiner = newBrowser();
    await joinStory(joiner, storyId, nameInTest("Sug-turn-joiner"));
    const holderId = (await readStory(writer, storyId)).turn.holderId;
    const waiting = holderId === (await readStory(joiner, storyId)).me ? writer : joiner;

    expect((await suggestionReport(waiting, storyId, "A knock.")).status).toBe(201);
    const stranger = await suggestionReport(newBrowser(), storyId, "A knock.");
    expect(stranger.status).toBe(403);
    expect(await readError(stranger)).toBe("not_participant");
    expect(await stored(storyId)).toHaveLength(1);
  });

  it.each([
    ["empty", ""],
    ["blank", "   "],
    ["one character over a passage", "😀".repeat(281)],
  ])("refuses text that is %s", async (kind, text) => {
    const { writer, storyId } = await storyOf(`Sug-${kind.slice(0, 5)}`);

    const response = await suggestionReport(writer, storyId, text);

    expect(response.status).toBe(400);
    expect(await readError(response)).toBe("bad_request");
    expect(await stored(storyId)).toEqual([]);
  });

  it("takes text as long as a passage, counted as passages are", async () => {
    const { writer, storyId } = await storyOf("Sug-long");

    expect((await suggestionReport(writer, storyId, "😀".repeat(280))).status).toBe(201);
  });

  it.each([
    ["both", { passageId: "x", suggestionText: "A knock.", reason: "other" }],
    ["neither", { reason: "other" }],
  ])("refuses a body with %s a passage and a suggestion", async (kind, body) => {
    const { writer, storyId } = await storyOf(`Sug-${kind}`);

    const response = await writer.post(`/api/stories/${storyId}/reports`, body);

    expect(response.status).toBe(400);
    expect(await stored(storyId)).toEqual([]);
  });

  it("takes ten an hour from one user in one story, and counts no passage", async () => {
    const { writer, storyId } = await storyOf("Sug-limit");
    const joiner = newBrowser();
    await joinStory(joiner, storyId, nameInTest("Sug-limit-joiner"));
    const [opening] = (await readStory(joiner, storyId)).passages;
    const second = newBrowser();
    const otherStory = await createStory(second, nameInTest("Sug-limit-other"));
    await joinStory(joiner, otherStory);
    expect((await report(joiner, storyId, opening?.id ?? "")).status).toBe(201);
    clock.now = T0;
    for (let sent = 0; sent < 10; sent += 1) {
      expect((await suggestionReport(joiner, storyId, "A knock.")).status).toBe(201);
    }

    clock.now = T0 + 60 * 60 * 1000 - 1;
    const over = await suggestionReport(joiner, storyId, "A knock.");

    expect(over.status).toBe(429);
    expect(await readError(over)).toBe("too_many_reports");
    expect(await stored(storyId)).toHaveLength(11);
    // Neither another story, another user nor a report of a passage is held back.
    expect((await suggestionReport(joiner, otherStory, "A knock.")).status).toBe(201);
    expect((await suggestionReport(writer, storyId, "A knock.")).status).toBe(201);
    expect((await report(joiner, storyId, opening?.id ?? "")).status).toBe(200);
    // Closing a report frees no place.
    await testEnv.env.DB.prepare("UPDATE reports SET status = 'closed' WHERE story_id = ?")
      .bind(storyId)
      .run();
    expect((await suggestionReport(joiner, storyId, "A knock.")).status).toBe(429);

    clock.now = T0 + 60 * 60 * 1000;
    expect((await suggestionReport(joiner, storyId, "A knock.")).status).toBe(201);
    clock.now = T0;
  });

  it("lets no more than ten through when they arrive together", async () => {
    const { writer, storyId } = await storyOf("Sug-race");

    const responses = await Promise.all(
      Array.from({ length: 13 }, () => suggestionReport(writer, storyId, "A knock.")),
    );

    expect(responses.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([
      ...Array<number>(10).fill(201),
      ...Array<number>(3).fill(429),
    ]);
    expect(await stored(storyId)).toHaveLength(10);
  });

  it("emails each one, with its text", async () => {
    const writer = createBrowser(mailed, testEnv.env);
    const storyId = await createStory(writer, nameInTest("Sug-mail"));

    const id = await reportId(await suggestionReport(writer, storyId, "A knock."));

    await Promise.all(writer.backgroundWork);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]?.text).toContain(`close ${id}`);
    expect(mailer.sent[0]?.text).toContain("> A knock.");
  });
});
