import { afterEach, describe, expect, it, vi } from "vitest";

import type { CreateStoryResponse } from "../../shared/api";
import type { ApiResult } from "../api/api";
import { STORY_WAIT_LIMIT_MS } from "./requestLimit";
import { createStoryStart, onStoryStarted, storiesStarted } from "./storyStart";

const request = {
  copyrightTermsVersion: 1,
  displayName: "Ada",
  opening: "The tide went out. ",
};
const offline: ApiResult<CreateStoryResponse> = { ok: false, failure: { type: "network" } };
const started: ApiResult<CreateStoryResponse> = { ok: true, value: { storyId: "abc12" } };

function storyStartWith() {
  const replies: ((reply: ApiResult<CreateStoryResponse>) => void)[] = [];
  const create = vi.fn<() => Promise<ApiResult<CreateStoryResponse>>>(
    () =>
      new Promise((resolve) => {
        replies.push(resolve);
      }),
  );
  const clearIfStill = vi.fn<(account: string | null, text: string) => void>();
  const storyStart = createStoryStart(create, { clearIfStill });

  return {
    storyStart,
    create,
    clearIfStill,
    answer: (reply: typeof started) => replies.shift()?.(reply),
  };
}

/** A story sent, and the page's wait for it over. */
async function unanswered() {
  vi.useFakeTimers();
  const stubbed = storyStartWith();
  const sent = stubbed.storyStart.send(request, null);
  await vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS);
  await sent;

  return stubbed;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("storyStart", () => {
  it("sends a story once, forgets its draft and tells whoever lists stories", async () => {
    const { storyStart, create, clearIfStill, answer } = storyStartWith();
    const listed = vi.fn<() => void>();
    const stop = onStoryStarted(listed);
    const startedBefore = storiesStarted.getSnapshot();

    const sent = storyStart.send(request, "ana");
    expect(storyStart.getSnapshot()).toEqual({ sending: true, failure: null, earlier: null });
    await expect(storyStart.send(request, "ana")).resolves.toBeNull();
    expect(create).toHaveBeenCalledExactlyOnceWith(request);
    expect(listed).not.toHaveBeenCalled();

    answer(started);
    await expect(sent).resolves.toEqual({ ok: true, value: "abc12" });
    expect(storyStart.getSnapshot()).toEqual({ sending: false, failure: null, earlier: null });
    expect(clearIfStill).toHaveBeenCalledExactlyOnceWith("ana", request.opening);
    expect(listed).toHaveBeenCalledOnce();
    expect(storiesStarted.getSnapshot()).toBe(startedBefore + 1);

    stop();
    const again = storyStart.send(request, "ana");
    answer(started);
    await again;
    expect(listed).toHaveBeenCalledOnce();
  });

  it("keeps the draft and the reason when a story is refused, until the next try", async () => {
    const { storyStart, clearIfStill, answer } = storyStartWith();

    const refused = storyStart.send(request, null);
    answer(offline);
    await expect(refused).resolves.toEqual(offline);
    expect(storyStart.getSnapshot()).toEqual({
      sending: false,
      failure: { type: "network" },
      earlier: null,
    });
    expect(clearIfStill).not.toHaveBeenCalled();

    void storyStart.send(request, null);
    expect(storyStart.getSnapshot()).toEqual({ sending: true, failure: null, earlier: null });
  });

  // Pins that a writer who left the page while their story was on its way learns that it failed when
  // they come back, and that the reason does not come back with them a second time.
  it("holds a reason that came with no page open for the next page only", async () => {
    const { storyStart, answer } = storyStartWith();
    const refused = storyStart.send(request, null);
    answer(offline);
    await refused;

    const close = storyStart.subscribe(() => undefined);
    expect(storyStart.getSnapshot().failure).toEqual({ type: "network" });
    close();

    expect(storyStart.getSnapshot().failure).toBeNull();
  });

  it("leaves a failure to a page that tells of it itself", async () => {
    const { storyStart, answer } = storyStartWith();
    const refused = storyStart.send(request, null, ({ type }) => type === "network");
    answer(offline);

    await expect(refused).resolves.toEqual(offline);
    expect(storyStart.getSnapshot()).toEqual({ sending: false, failure: null, earlier: null });
  });

  it("forgets the reason once the writer changes something", async () => {
    const { storyStart, answer } = storyStartWith();
    const refused = storyStart.send(request, null);
    answer(offline);
    await refused;

    storyStart.forgetOutcome("opening");
    expect(storyStart.getSnapshot()).toEqual({ sending: false, failure: null, earlier: null });
  });

  // Pins that nothing typed brings back a button that can't work.
  it("keeps a suspension however much is changed", async () => {
    const { storyStart, answer } = storyStartWith();
    const failure = { type: "rejected", status: 403, code: "user_suspended" } as const;
    const refused = storyStart.send(request, null);
    answer({ ok: false, failure });
    await refused;

    storyStart.forgetOutcome("opening");
    storyStart.forgetOutcome("displayName");
    expect(storyStart.getSnapshot().failure).toEqual(failure);
  });

  // Pins that a refused text stays refused while the other one is typed.
  it.each([
    ["opening", "displayName"],
    ["displayName", "opening"],
  ] as const)("keeps a refused %s until it changes", async (field, other) => {
    const { storyStart, answer } = storyStartWith();
    const failure = { type: "rejected", status: 400, code: "text_not_allowed", field } as const;
    const refused = storyStart.send(request, null);
    answer({ ok: false, failure });
    await refused;

    storyStart.forgetOutcome(other);
    expect(storyStart.getSnapshot().failure).toEqual(failure);
    storyStart.forgetOutcome(field);
    expect(storyStart.getSnapshot().failure).toBeNull();
  });

  // Pins that a server that never answers does not lock the page, and that a story it did start is
  // still found: its draft goes and the list hears of it, so that nobody starts it again.
  it("stops waiting after a time, and takes an answer that comes later", async () => {
    vi.useFakeTimers();
    const { storyStart, clearIfStill, answer } = storyStartWith();
    const listed = vi.fn<() => void>();
    const stop = onStoryStarted(listed);
    const sent = storyStart.send(request, "ana");

    await vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS);
    await expect(sent).resolves.toBeNull();
    expect(storyStart.getSnapshot()).toEqual({
      sending: false,
      failure: null,
      earlier: "unanswered",
    });
    expect(clearIfStill).not.toHaveBeenCalled();

    answer(started);
    await vi.advanceTimersByTimeAsync(0);
    expect(clearIfStill).toHaveBeenCalledExactlyOnceWith("ana", request.opening);
    expect(listed).toHaveBeenCalledOnce();
    expect(storyStart.getSnapshot()).toEqual({ sending: false, failure: null, earlier: "started" });
    storyStart.forgetOutcome("opening");
    expect(storyStart.getSnapshot()).toEqual({ sending: false, failure: null, earlier: null });

    const failed = storyStart.send(request, "ana");
    await vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS);
    await failed;
    answer(offline);
    await vi.advanceTimersByTimeAsync(0);
    expect(listed).toHaveBeenCalledOnce();
    stop();
  });

  // Pins that a second try that is refused, or a change to the words, does not take away the advice to
  // look for the first story, and that leaving the page does.
  it("still says a story may have started when the next try fails", async () => {
    const { storyStart, answer } = await unanswered();
    const close = storyStart.subscribe(() => undefined);
    void storyStart.send(request, null);
    answer(offline);
    answer(offline);
    await vi.advanceTimersByTimeAsync(0);
    const refusedToo = { sending: false, failure: { type: "network" }, earlier: "unanswered" };
    expect(storyStart.getSnapshot()).toEqual(refusedToo);

    storyStart.forgetOutcome("opening");
    expect(storyStart.getSnapshot()).toEqual({ ...refusedToo, failure: null });
    close();
    expect(storyStart.getSnapshot().earlier).toBeNull();
  });

  // Pins that a draft never goes without a word: the late story is told of whatever has happened since.
  it("says that a story started late when the writer has changed something meanwhile", async () => {
    const { storyStart, clearIfStill, answer } = await unanswered();
    storyStart.forgetOutcome("opening");

    answer(started);
    await vi.advanceTimersByTimeAsync(0);

    expect(clearIfStill).toHaveBeenCalledOnce();
    expect(storyStart.getSnapshot().earlier).toBe("started");
  });

  it.each([
    ["forgets the refusal of a second try of the same story", request.opening, null],
    ["keeps the refusal of another story", "The tide came in.", { type: "network" }],
  ])("%s once the first has started late", async (_does, opening, failure) => {
    const { storyStart, answer } = await unanswered();
    const second = storyStart.send({ ...request, opening }, null);
    answer(started);
    await vi.advanceTimersByTimeAsync(0);
    expect(storyStart.getSnapshot()).toEqual({ sending: true, failure: null, earlier: "started" });

    answer(offline);
    await second;

    expect(storyStart.getSnapshot()).toEqual({ sending: false, failure, earlier: "started" });
  });
});
