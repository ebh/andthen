import { describe, expect, it, vi } from "vitest";

import type { SessionState } from "./accountSession";
import { SLOW_AFTER_MS, createSignInCompletion } from "./signInCompletion";
import { createStore } from "./store";

function setUp({ isSignedIn }: { isSignedIn: boolean | undefined }) {
  const session = createStore<SessionState>({ isLoaded: isSignedIn !== undefined, isSignedIn });
  const merge = Promise.withResolvers<undefined>();
  const addDeviceUser = vi.fn<() => Promise<void>>(() => merge.promise);
  const openNextPage = vi.fn<() => void>();

  return {
    completion: createSignInCompletion(session, { addDeviceUser, openNextPage }),
    addDeviceUser,
    openNextPage,
    setSignedIn: (next: boolean) => {
      session.update(() => ({ isLoaded: true, isSignedIn: next }));
    },
    finishMerge: async () => {
      merge.resolve(undefined);
      await vi.waitFor(() => merge.promise);
      await Promise.resolve();
    },
  };
}

describe("createSignInCompletion", () => {
  it.each([undefined, false])("asks for a sign-in while isSignedIn is %s", (isSignedIn) => {
    const { completion, addDeviceUser } = setUp({ isSignedIn });
    completion.subscribe(() => undefined);

    expect(completion.getSnapshot()).toBe("form");
    expect(addDeviceUser).not.toHaveBeenCalled();
  });

  it("is finishing from the first read when the reader arrives signed in", () => {
    const { completion } = setUp({ isSignedIn: true });

    expect(completion.getSnapshot()).toBe("finishing");
  });

  it("starts finishing when someone signs in, and says so", () => {
    const { completion, addDeviceUser, setSignedIn } = setUp({ isSignedIn: false });
    const listener = vi.fn<() => void>();
    completion.subscribe(listener);

    setSignedIn(true);

    expect(completion.getSnapshot()).toBe("finishing");
    expect(listener).toHaveBeenCalledOnce();
    expect(addDeviceUser).toHaveBeenCalledOnce();
  });

  // Pins the order: a page opened before the merge would not find the device's stories.
  it("opens the next page only once the stories are in the account", async () => {
    const { completion, openNextPage, finishMerge } = setUp({ isSignedIn: true });
    completion.subscribe(() => undefined);

    expect(openNextPage).not.toHaveBeenCalled();

    await finishMerge();

    expect(openNextPage).toHaveBeenCalledOnce();
  });

  it("does not send a reader home who has left the page", async () => {
    const { completion, openNextPage, finishMerge } = setUp({ isSignedIn: true });

    completion.subscribe(() => undefined)();
    await finishMerge();

    expect(openNextPage).not.toHaveBeenCalled();
  });

  it("asks for a sign-in again when the session ends during the merge", async () => {
    const { completion, openNextPage, setSignedIn, finishMerge } = setUp({ isSignedIn: true });
    completion.subscribe(() => undefined);

    setSignedIn(false);
    await finishMerge();

    expect(completion.getSnapshot()).toBe("form");
    expect(openNextPage).not.toHaveBeenCalled();
  });

  // Pins StrictMode's second mount and a quick sign-out and in: one merge, one trip home.
  it("runs one merge when it is started again while that merge runs", async () => {
    const { completion, addDeviceUser, openNextPage, finishMerge } = setUp({ isSignedIn: true });

    completion.subscribe(() => undefined)();
    completion.subscribe(() => undefined);
    await finishMerge();

    expect(addDeviceUser).toHaveBeenCalledOnce();
    expect(openNextPage).toHaveBeenCalledOnce();
  });

  it("merges again for a sign-in after the first has finished", async () => {
    const { completion, addDeviceUser, setSignedIn, finishMerge } = setUp({ isSignedIn: true });
    completion.subscribe(() => undefined);
    await finishMerge();

    setSignedIn(false);
    setSignedIn(true);

    expect(addDeviceUser).toHaveBeenCalledTimes(2);
  });

  it("says it is slow only once finishing has taken that long", () => {
    vi.useFakeTimers();
    const { completion } = setUp({ isSignedIn: true });
    completion.subscribe(() => undefined);

    vi.advanceTimersByTime(SLOW_AFTER_MS - 1);
    expect(completion.getSnapshot()).toBe("finishing");
    vi.advanceTimersByTime(1);

    expect(completion.getSnapshot()).toBe("slow");
    vi.useRealTimers();
  });

  // Pins that a session refresh does not take the slow line away while the merge still runs.
  it("stays slow when the session reports again", () => {
    vi.useFakeTimers();
    const { completion, setSignedIn } = setUp({ isSignedIn: true });
    completion.subscribe(() => undefined);
    vi.advanceTimersByTime(SLOW_AFTER_MS);

    setSignedIn(true);

    expect(completion.getSnapshot()).toBe("slow");
    vi.useRealTimers();
  });

  it("asks for a sign-in again when the session ends after it turned slow", () => {
    vi.useFakeTimers();
    const { completion, setSignedIn } = setUp({ isSignedIn: true });
    completion.subscribe(() => undefined);
    vi.advanceTimersByTime(SLOW_AFTER_MS);

    setSignedIn(false);

    expect(completion.getSnapshot()).toBe("form");
    vi.useRealTimers();
  });

  it("drops the slow timer once the merge finishes in time", async () => {
    vi.useFakeTimers();
    const { completion, finishMerge } = setUp({ isSignedIn: true });
    completion.subscribe(() => undefined);

    await finishMerge();

    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  // Pins that a sign-out during the merge leaves the form, even when the timer then fires.
  it("does not call the form slow", () => {
    vi.useFakeTimers();
    const { completion, setSignedIn } = setUp({ isSignedIn: true });
    completion.subscribe(() => undefined);
    setSignedIn(false);

    vi.advanceTimersByTime(SLOW_AFTER_MS);

    expect(completion.getSnapshot()).toBe("form");
    vi.useRealTimers();
  });
});
