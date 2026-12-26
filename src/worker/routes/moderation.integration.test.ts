import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";

import { createReportResponseSchema } from "../../shared/api";
import { reportsResponseSchema } from "../../shared/moderationApi";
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
import { createModerator, MODERATION_SECRET } from "../testing/moderator";
import { userIdOf } from "../testing/users";
import { createTestEnv, type TestEnv } from "../testing/testEnv";

describe("moderating reports", () => {
  let testEnv: TestEnv;
  const clock: Clock = { now: T0 };
  const app = createTestApp(clock);

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  const moderator = () => createModerator(app, testEnv.env);
  const newBrowser = () => createBrowser(app, testEnv.env);

  // Each report is of the opening of a new story, a millisecond after the one before.
  async function reportOpening(name: string): Promise<{ reportId: string; ben: Browser }> {
    const ana = newBrowser();
    const ben = newBrowser();
    const storyId = await createStory(ana, nameInTest(`Ana ${name}`), `Opening ${name}.`);
    await joinStory(ben, storyId, nameInTest(`Ben ${name}`));
    const passageId = (await readStory(ben, storyId)).passages[0]?.id;
    clock.now += 1;
    const response = await ben.post(`/api/stories/${storyId}/reports`, {
      passageId,
      reason: "other",
    });

    return { reportId: createReportResponseSchema.parse(await response.json()).reportId, ben };
  }

  async function openReports(query = "") {
    return reportsResponseSchema.parse(
      await (await moderator().get(`/api/reports${query}`)).json(),
    );
  }

  // Run first, while no report is left over from another test.
  it("lists the open reports oldest first, a page at a time, and drops a closed one", async () => {
    const logged = vi.spyOn(console, "log").mockImplementation(() => undefined);
    onTestFinished(() => {
      logged.mockRestore();
    });
    const first = await reportOpening("one");
    const second = await reportOpening("two");
    const third = await reportOpening("three");

    const page = await openReports("?limit=2");
    const rest = await openReports(`?limit=2&cursor=${page.nextCursor ?? ""}`);

    expect(page.reports.map((report) => report.id)).toEqual([first.reportId, second.reportId]);
    expect(page.nextCursor).toBe(second.reportId);
    expect(rest.reports).toEqual([expect.objectContaining({ text: "Opening three." })]);
    expect(rest.nextCursor).toBeNull();
    expect((await openReports("?limit=3")).nextCursor).toBeNull();

    const closed = await moderator().post(`/api/reports/${second.reportId}/close`, {});
    const again = await moderator().post(`/api/reports/${second.reportId}/close`, {});

    expect([closed.status, again.status]).toEqual([204, 204]);
    expect((await openReports()).reports.map((report) => report.id)).toEqual([
      first.reportId,
      third.reportId,
    ]);
    // A cursor still works once its report is closed.
    expect((await openReports(`?cursor=${second.reportId}`)).reports).toHaveLength(1);
    expect(logged).toHaveBeenCalledWith("Moderation", {
      action: "close",
      id: second.reportId,
      outcome: "done",
    });
  });

  // Pins that the list holds a report with no passage, which a join on passages would drop.
  it("lists a suggestion's report with the text the reporter sent", async () => {
    const logged = vi.spyOn(console, "log").mockImplementation(() => undefined);
    onTestFinished(() => {
      logged.mockRestore();
    });
    const ana = newBrowser();
    const storyId = await createStory(ana, nameInTest("Ana suggested"));
    clock.now += 1;
    const response = await ana.post(`/api/stories/${storyId}/reports`, {
      suggestionText: "A knock.",
      reason: "other",
    });
    const { reportId } = createReportResponseSchema.parse(await response.json());

    expect((await openReports()).reports.at(-1)).toEqual({
      id: reportId,
      reason: "other",
      createdAt: clock.now,
      storyId,
      reporterId: await userIdOf(testEnv.env.DB, ana),
      suggestionText: "A knock.",
    });
    // The list holds every open report, so one left open would show up in the other tests.
    expect((await moderator().post(`/api/reports/${reportId}/close`, {})).status).toBe(204);
  });

  it("does not find a report that isn't there", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    onTestFinished(() => {
      vi.restoreAllMocks();
    });

    const response = await moderator().post("/api/reports/nothing/close", {});

    expect(response.status).toBe(404);
    expect(await readError(response)).toBe("not_found");
  });

  it.each(["?limit=0", "?limit=101", "?cursor=nothing"])("refuses the query %s", async (query) => {
    expect((await moderator().get(`/api/reports${query}`)).status).toBe(400);
  });

  it.each([
    ["no credential", {}, "Bearer"],
    [
      "another secret",
      { Authorization: `Bearer ${"x".repeat(40)}` },
      'Bearer error="invalid_token"',
    ],
  ])("refuses a request with %s", async (_, headers, challenge) => {
    const read = await newBrowser().get("/api/reports", { headers });
    const write = await newBrowser().post("/api/reports/nothing/close", {}, { headers });

    for (const response of [read, write]) {
      expect(response.status).toBe(401);
      expect(response.headers.get("WWW-Authenticate")).toBe(challenge);
      expect(await response.json()).toEqual({ error: "unauthorized" });
    }
  });

  it("refuses the right secret where the environment has none", async () => {
    const response = await newBrowser().get("/api/reports", {
      headers: { Authorization: `Bearer ${MODERATION_SECRET}` },
      env: { ...testEnv.env, MODERATION_SECRET: undefined },
    });

    expect(response.status).toBe(401);
  });

  it("gives the secret no standing on a user's route", async () => {
    const response = await moderator().get("/api/users/me");

    expect(response.status).toBe(401);
    expect(await readError(response)).toBe("invalid_session_token");
  });
});
