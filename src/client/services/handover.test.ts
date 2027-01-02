import { describe, expect, it, vi } from "vitest";

import type { PreviewHandoverResponse, RedeemHandoverResponse } from "../../shared/api";
import type { ApiFailure, ApiResult, previewHandover, redeemHandover } from "../api/api";
import {
  createArrivedPass,
  stopBeingThem,
  type ArrivedPass,
  type HandoverEnvironment,
} from "./handover";

const BEN: PreviewHandoverResponse = {
  displayName: "Ben",
  storyId: "abc12",
  opening: "The lighthouse went dark.",
  openingAuthorId: "u-ada",
  storyCount: 2,
  needsMerge: false,
};
const NETWORK: ApiFailure = { type: "network" };
const rejected = (
  code: "handover_invalid" | "handover_needs_merge" | "user_suspended" | "stale_turn",
): ApiFailure => ({ type: "rejected", status: 409, code });

const ok = <Value>(value: Value): ApiResult<Value> => ({ ok: true, value });
const no = (failure: ApiFailure): ApiResult<never> => ({ ok: false, failure });

function open(type: ArrivedPass["type"], person: Partial<PreviewHandoverResponse> = {}) {
  const happened: string[] = [];
  const preview = vi.fn<typeof previewHandover>(() => Promise.resolve(ok({ ...BEN, ...person })));
  const answer: RedeemHandoverResponse = {
    storyId: "abc12",
    unsentPassage: "And then it",
    canUndo: true,
  };
  const redeem = vi.fn<typeof redeemHandover>(() => Promise.resolve(ok(answer)));
  const forget = vi.fn<() => Promise<void>>(() => {
    happened.push("secret forgotten");

    return Promise.resolve();
  });
  const environment: HandoverEnvironment = {
    preview,
    redeem,
    secret: { read: () => Promise.resolve("app-secret"), forget },
    keepUnsentPassage: (storyId, text) => {
      happened.push(`kept ${storyId}: ${text}`);
    },
    tellUserChanged: () => {
      happened.push("user changed");
    },
    refreshTurnAlerts: () => {
      happened.push("alerts saved again");

      return Promise.resolve();
    },
  };
  const pass = createArrivedPass(
    { type, secret: "pass" },
    {
      authorsSeen: (userIds) => {
        happened.push(`authors ${userIds.join()}`);
      },
      onDone: (storyId) => {
        happened.push(`opened ${storyId ?? "home"}`);
      },
    },
    environment,
  );
  const close = pass.subscribe(() => undefined);
  const settles = (state: string) =>
    vi.waitFor(() => {
      expect(pass.getSnapshot()).toMatchObject({ type: state });
    });

  return { pass, preview, redeem, forget, happened, close, settles };
}

const ARRIVED = [
  "kept abc12: And then it",
  "secret forgotten",
  "user changed",
  "alerts saved again",
  "opened abc12",
];

describe("a pass the app asked for", () => {
  it("is used at once, with the app's own secret", async () => {
    const { pass, preview, redeem, happened, settles } = open("app_started");
    expect(pass.getSnapshot()).toEqual({ type: "loading" });

    await settles("done");

    expect(preview).toHaveBeenCalledExactlyOnceWith({ secret: "pass", appSecret: "app-secret" });
    expect(redeem).toHaveBeenCalledExactlyOnceWith({
      secret: "pass",
      appSecret: "app-secret",
      mergeStories: false,
    });
    expect(happened).toEqual(ARRIVED);
  });

  it("asks before it puts stories together", async () => {
    const { pass, redeem, happened, settles } = open("app_started", { needsMerge: true });
    await settles("asking");
    expect(redeem).not.toHaveBeenCalled();
    expect(happened).toEqual(["authors u-ada"]);

    pass.agree();

    await settles("done");
    expect(redeem).toHaveBeenCalledExactlyOnceWith({
      secret: "pass",
      appSecret: "app-secret",
      mergeStories: true,
    });
  });

  // The app keeps its secret until an answer arrives, or the repeat would be refused.
  it("is tried again in full after an answer that was lost", async () => {
    const { pass, redeem, forget, settles } = open("app_started");
    redeem.mockResolvedValueOnce(no(NETWORK));
    await settles("failed");
    expect(forget).not.toHaveBeenCalled();

    pass.tryAgain();
    expect(pass.getSnapshot()).toEqual({ type: "loading" });
    await settles("done");

    pass.tryAgain();
    expect(pass.getSnapshot()).toEqual({ type: "done" });
  });

  it("still opens the story when the phone can't forget the secret", async () => {
    const { forget, happened, settles } = open("app_started");
    forget.mockRejectedValueOnce(new Error("locked"));

    await settles("done");

    expect(happened.at(-1)).toBe("opened abc12");
  });
});

describe("a pass from a button in the browser", () => {
  // Anyone can make one and send it, so it is never used unasked nor passed off as the app's own.
  it("always asks, and never shows the app's secret", async () => {
    const { pass, preview, redeem, happened, settles } = open("page_started");

    await settles("asking");

    expect(pass.getSnapshot()).toEqual({ type: "asking", person: BEN, busy: false, failure: null });
    expect(preview).toHaveBeenCalledExactlyOnceWith({ secret: "pass" });
    expect(redeem).not.toHaveBeenCalled();

    pass.agree();
    pass.agree();
    expect(pass.getSnapshot()).toMatchObject({ busy: true });
    await settles("done");

    expect(redeem).toHaveBeenCalledExactlyOnceWith({ secret: "pass", mergeStories: false });
    expect(happened).toEqual(["authors u-ada", ...ARRIVED]);
  });

  it.each([NETWORK, rejected("stale_turn")])("asks again after %j", async (failure) => {
    const { pass, redeem, settles } = open("page_started");
    await settles("asking");
    redeem.mockResolvedValueOnce(no(failure));

    pass.agree();

    await vi.waitFor(() => {
      expect(pass.getSnapshot()).toMatchObject({ type: "asking", busy: false, failure });
    });
    pass.agree();
    expect(pass.getSnapshot()).toMatchObject({ busy: true, failure: null });
    await settles("done");
  });

  it.each([
    rejected("handover_invalid"),
    rejected("handover_needs_merge"),
    rejected("user_suspended"),
  ])("puts the question away after %j", async (failure) => {
    const { pass, redeem, settles } = open("page_started");
    await settles("asking");
    redeem.mockResolvedValueOnce(no(failure));

    pass.agree();

    await settles("failed");
    expect(pass.getSnapshot()).toEqual({ type: "failed", failure });
  });

  it("says so when the server can't tell who it is", async () => {
    const { pass, preview, settles } = open("page_started");
    preview.mockReset().mockResolvedValue(no(NETWORK));

    await settles("failed");
    pass.agree();

    expect(pass.getSnapshot()).toEqual({ type: "failed", failure: NETWORK });
  });

  it("opens home with no story, and names no author", async () => {
    const { pass, redeem, happened, settles } = open("page_started", { openingAuthorId: null });
    redeem.mockResolvedValueOnce(ok({ storyId: null, canUndo: true }));
    await settles("asking");

    pass.agree();

    await settles("done");
    expect(happened).toEqual([
      "secret forgotten",
      "user changed",
      "alerts saved again",
      "opened home",
    ]);
  });

  it("opens nothing once its page has gone, though the app is them by then", async () => {
    const { pass, happened, close, settles } = open("page_started");
    await settles("asking");

    pass.agree();
    close();

    await settles("done");
    expect(happened.at(-1)).toBe("alerts saved again");
  });
});

describe("stopBeingThem", () => {
  // Left on, the phone would go on getting that person's turns.
  it.each([
    [true, true, ["alerts off", "undone", "user changed"]],
    [false, true, ["alerts off"]],
    [true, false, ["alerts off", "undone"]],
  ])("takes the push address off first: %j, %j", async (alertsOff, undone, steps) => {
    const { happened, environment } = undoing(alertsOff, undone);

    expect(await stopBeingThem(environment)).toBe(alertsOff && undone);
    expect(happened).toEqual(steps);
  });
});

function undoing(alertsOff: boolean, undone: boolean) {
  const happened: string[] = [];

  return {
    happened,
    environment: {
      turnOffAlerts: () => {
        happened.push("alerts off");

        return Promise.resolve(alertsOff);
      },
      undo: () => {
        happened.push("undone");

        return Promise.resolve(undone ? ok(null) : no(NETWORK));
      },
      tellUserChanged: () => {
        happened.push("user changed");
      },
    },
  };
}
