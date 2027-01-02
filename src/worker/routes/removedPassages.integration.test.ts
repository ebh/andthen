import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  createReportResponseSchema,
  leftStoryErrorBodySchema,
  myStoriesResponseSchema,
  notParticipantErrorBodySchema,
} from "../../shared/api";
import { removePassageResponseSchema } from "../../shared/moderationApi";
import { TURN_WINDOW_MS } from "../../shared/validation";
import { passTimedOutTurn } from "../stories/turnTimeout";
import { fakeProvider } from "../suggestions/fake";
import type { SuggestionProvider } from "../suggestions/provider";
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
  giveSuggestionConsent,
} from "../testing/browser";
import { createFakePushSender } from "../testing/fakePushSender";
import { createModerator } from "../testing/moderator";
import { userIdOf } from "../testing/users";
import { putPushSubscription } from "../testing/pushSubscriptions";
import { createTestEnv, type TestEnv } from "../testing/testEnv";

const OPENING = "Unrepeatable opening words.";

interface Told {
  storyId: string;
  method: string;
  version: number;
}

function recorder(told: Told[], call: Omit<Told, "version">) {
  return (message: { version: number }) => {
    told.push({ ...call, version: message.version });

    return Promise.resolve();
  };
}

async function listed(browser: Browser, storyId: string) {
  const response = await browser.get("/api/stories");
  const { stories } = myStoriesResponseSchema.parse(await response.json());

  return stories.find((summary) => summary.id === storyId);
}

async function subscribe(browser: Browser, name: string): Promise<void> {
  await putPushSubscription(browser, {
    endpoint: `https://fcm.googleapis.com/send/${name}`,
    keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
  });
}

function suggest(browser: Browser, storyId: string) {
  return browser.post(`/api/stories/${storyId}/suggestions`, {});
}

describe("a removed passage", () => {
  let testEnv: TestEnv;
  let env: Env;
  const clock: Clock = { now: T0 };
  const sender = createFakePushSender();
  // What the model was asked to continue, each time.
  const asked: string[] = [];
  const provider: SuggestionProvider = {
    suggest: (storyText) => {
      asked.push(storyText);

      return fakeProvider.suggest(storyText);
    },
  };
  const app = createTestApp(clock, undefined, provider, undefined, sender);
  // What each story's room was told to do.
  const told: Told[] = [];

  beforeAll(async () => {
    testEnv = await createTestEnv();
    env = Object.assign({}, testEnv.env, {
      STORY_ROOM: {
        getByName: (storyId: string) => ({
          notify: recorder(told, { storyId, method: "notify" }),
          refresh: recorder(told, { storyId, method: "refresh" }),
        }),
      },
    });
    vi.spyOn(console, "log").mockImplementation(() => undefined);
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await testEnv.dispose();
  });

  const newBrowser = () => createBrowser(app, env);
  const moderator = () => createModerator(app, env);

  // Ana writes the opening and Ben joins, which gives him the turn.
  async function story() {
    const ana = newBrowser();
    const ben = newBrowser();
    const storyId = await createStory(ana, nameInTest("Ana"), OPENING);
    await joinStory(ben, storyId, nameInTest("Ben"));
    const view = await readStory(ben, storyId);
    const [opening] = view.passages;
    if (opening === undefined) {
      throw new Error("A story has an opening");
    }

    return { ana, ben, storyId, passageId: opening.id, before: view };
  }

  async function act(action: "remove" | "restore", passageId: string): Promise<number> {
    const owner = moderator();
    const response = await owner.post(`/api/passages/${passageId}/${action}`, {});
    await Promise.all(owner.backgroundWork);

    return response.status;
  }

  async function removedStory() {
    const made = await story();
    await act("remove", made.passageId);

    return made;
  }

  async function removedAt(passageId: string): Promise<unknown> {
    const row = await testEnv.env.DB.prepare(
      "SELECT removed_at AS removedAt, text FROM passages WHERE id = ?",
    )
      .bind(passageId)
      .all();

    return row.results[0];
  }

  it("is blank for every writer, its author included, with the turn as it was", async () => {
    const { ana, ben, storyId, before } = await removedStory();

    for (const writer of [ana, ben]) {
      const view = await readStory(writer, storyId);

      expect(view.passages).toEqual([{ ...before.passages[0], text: "", removed: true }]);
      expect(view.turn).toEqual(before.turn);
    }
  });

  it("keeps its text and the time it was first removed", async () => {
    const { passageId } = await removedStory();
    clock.now += 1000;

    expect(await act("remove", passageId)).toBe(200);
    expect(await removedAt(passageId)).toEqual({ removedAt: clock.now - 1000, text: OPENING });
  });

  it("tells the open pages to refetch, leaving the turn's timer alone", async () => {
    const { storyId, passageId, before } = await story();
    told.length = 0;

    await act("remove", passageId);
    await act("restore", passageId);

    const refresh = { storyId, method: "refresh", version: before.turn.version };
    expect(told).toEqual([refresh, refresh]);
  });

  // Pins the ID to suspend: the one in an old report email is gone once its author has signed in.
  it("answers with who wrote it now", async () => {
    const { ana, passageId } = await story();
    const authorId = await userIdOf(testEnv.env.DB, ana);

    const response = await moderator().post(`/api/passages/${passageId}/remove`, {});

    expect(removePassageResponseSchema.parse(await response.json())).toEqual({ authorId });
  });

  it("is shown again once restored", async () => {
    const { ben, storyId, passageId, before } = await removedStory();

    expect(await act("restore", passageId)).toBe(204);
    expect(await act("restore", passageId)).toBe(204);
    expect((await readStory(ben, storyId)).passages).toEqual(before.passages);
  });

  it.each(["remove", "restore"] as const)("can't %s a passage that isn't there", async (action) => {
    expect(await act(action, "nothing")).toBe(404);
  });

  it("closes the open reports of it", async () => {
    const { ben, storyId, passageId } = await story();
    const response = await ben.post(`/api/stories/${storyId}/reports`, {
      passageId,
      reason: "other",
    });
    const { reportId } = createReportResponseSchema.parse(await response.json());

    await act("remove", passageId);
    await act("restore", passageId);

    const report = await testEnv.env.DB.prepare("SELECT status FROM reports WHERE id = ?")
      .bind(reportId)
      .all();
    expect(report.results).toEqual([{ status: "closed" }]);
  });

  it("leaves the list of stories with no opening words", async () => {
    const { ben, storyId } = await removedStory();

    expect(await listed(ben, storyId)).toMatchObject({ opening: "", openingRemoved: true });
  });

  it("says nothing of removal for a story whose opening is shown", async () => {
    const { ben, storyId } = await story();

    expect(await listed(ben, storyId)).not.toHaveProperty("openingRemoved");
  });

  it("is blank on the page of someone who left", async () => {
    const { ben, storyId, passageId } = await story();
    await ben.steps.leave(storyId);
    await act("remove", passageId);

    const response = await ben.get(`/api/stories/${storyId}`);

    expect(leftStoryErrorBodySchema.parse(await response.json())).toMatchObject({
      opening: "",
      openingRemoved: true,
    });
  });

  it("is blank for someone who has not joined", async () => {
    const { storyId } = await removedStory();

    const response = await newBrowser().get(`/api/stories/${storyId}`);
    const body = await response.text();

    expect(body).not.toContain(OPENING);
    expect(notParticipantErrorBodySchema.parse(JSON.parse(body))).toMatchObject({
      opening: "",
      openingRemoved: true,
    });
  });

  const pushedBodies = () => sender.sent.map(({ message }) => message.data.notification.body);

  it("is not quoted in the push a write sends", async () => {
    const { ana, storyId } = await removedStory();
    // With a third writer, a skip passes the turn on and is pushed.
    const cy = newBrowser();
    await joinStory(cy, storyId, nameInTest("Cy"));
    await subscribe(cy, "route");
    sender.sent.length = 0;

    await ana.steps.skip(storyId);
    await Promise.all(ana.backgroundWork);

    expect(pushedBodies()).toEqual([""]);
  });

  it("is not quoted in the push a timed-out turn sends", async () => {
    const { storyId } = await removedStory();
    // With a third writer, a lapsed turn passes on and is pushed.
    const cy = newBrowser();
    await joinStory(cy, storyId, nameInTest("Cy"));
    await subscribe(cy, "alarm");
    sender.sent.length = 0;

    await passTimedOutTurn(testEnv.env.DB, () => sender, {
      storyId,
      origin: "https://app.example.test",
      now: clock.now + TURN_WINDOW_MS + 1,
    });

    expect(pushedBodies()).toEqual([""]);
  });

  async function quotaUsed(storyId: string): Promise<number> {
    const result = await testEnv.env.DB.prepare(
      `SELECT r.id FROM suggestion_requests r JOIN participants p ON p.id = r.participant_id
       WHERE p.story_id = ?`,
    )
      .bind(storyId)
      .all();

    return result.results.length;
  }

  it("is left out of what the model reads", async () => {
    const { ana, ben, storyId, passageId } = await story();
    await ben.steps.write(storyId, "Ben’s turn.");
    await act("remove", passageId);
    asked.length = 0;
    await giveSuggestionConsent(ana);

    const response = await suggest(ana, storyId);

    expect(response.status).toBe(200);
    expect(asked).toEqual(["Ben’s turn."]);
  });

  it("leaves nothing to suggest from when it was the only one, and costs no quota", async () => {
    const { ben, storyId } = await removedStory();
    asked.length = 0;
    await giveSuggestionConsent(ben);

    const response = await suggest(ben, storyId);

    expect(response.status).toBe(503);
    expect(await readError(response)).toBe("ai_unavailable");
    expect(asked).toEqual([]);
    expect(await quotaUsed(storyId)).toBe(0);
  });
});
