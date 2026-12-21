import { describe, expect, it, vi } from "vitest";

import type { SessionState } from "./accountSession";
import { createSignInCompletion } from "./signInCompletion";
import { createStore } from "./store";

function setUp({ isSignedIn }: { isSignedIn: boolean | undefined }) {
  const session = createStore<SessionState>({ isLoaded: isSignedIn !== undefined, isSignedIn });
  const merge = Promise.withResolvers<undefined>();
  const addDeviceUser = vi.fn<() => Promise<void>>(() => merge.promise);
  const openHome = vi.fn<() => void>();

  return {
    completion: createSignInCompletion(session, { addDeviceUser, openHome }),
    addDeviceUser,
    openHome,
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

    expect(completion.getSnapshot()).toBe(false);
    expect(addDeviceUser).not.toHaveBeenCalled();
  });

  it("is finishing from the first read when the reader arrives signed in", () => {
    const { completion } = setUp({ isSignedIn: true });

    expect(completion.getSnapshot()).toBe(true);
  });

  it("starts finishing when someone signs in, and says so", () => {
    const { completion, addDeviceUser, setSignedIn } = setUp({ isSignedIn: false });
    const listener = vi.fn<() => void>();
    completion.subscribe(listener);

    setSignedIn(true);

    expect(completion.getSnapshot()).toBe(true);
    expect(listener).toHaveBeenCalledOnce();
    expect(addDeviceUser).toHaveBeenCalledOnce();
  });

  // Pins the order: the home page opened before the merge would not list the device's stories.
  it("opens the home page only once the stories are in the account", async () => {
    const { completion, openHome, finishMerge } = setUp({ isSignedIn: true });
    completion.subscribe(() => undefined);

    expect(openHome).not.toHaveBeenCalled();

    await finishMerge();

    expect(openHome).toHaveBeenCalledOnce();
  });

  it("does not send a reader home who has left the page", async () => {
    const { completion, openHome, finishMerge } = setUp({ isSignedIn: true });

    completion.subscribe(() => undefined)();
    await finishMerge();

    expect(openHome).not.toHaveBeenCalled();
  });

  it("asks for a sign-in again when the session ends during the merge", async () => {
    const { completion, openHome, setSignedIn, finishMerge } = setUp({ isSignedIn: true });
    completion.subscribe(() => undefined);

    setSignedIn(false);
    await finishMerge();

    expect(completion.getSnapshot()).toBe(false);
    expect(openHome).not.toHaveBeenCalled();
  });

  // Pins StrictMode's second mount and a quick sign-out and in: one merge, one trip home.
  it("runs one merge when it is started again while that merge runs", async () => {
    const { completion, addDeviceUser, openHome, finishMerge } = setUp({ isSignedIn: true });

    completion.subscribe(() => undefined)();
    completion.subscribe(() => undefined);
    await finishMerge();

    expect(addDeviceUser).toHaveBeenCalledOnce();
    expect(openHome).toHaveBeenCalledOnce();
  });

  it("merges again for a sign-in after the first has finished", async () => {
    const { completion, addDeviceUser, setSignedIn, finishMerge } = setUp({ isSignedIn: true });
    completion.subscribe(() => undefined);
    await finishMerge();

    setSignedIn(false);
    setSignedIn(true);

    expect(addDeviceUser).toHaveBeenCalledTimes(2);
  });
});
