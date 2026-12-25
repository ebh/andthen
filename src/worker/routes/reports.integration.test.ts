import { afterAll, beforeAll, describe, expect, it } from "vitest";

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
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { userIdOf } from "../testing/users";

const report = (
  browser: Browser,
  storyId: string,
  passageId: string,
  reason: ReportReason = "copied_work",
) => browser.post(`/api/stories/${storyId}/reports`, { passageId, reason });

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
