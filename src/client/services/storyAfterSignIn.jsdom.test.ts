import { beforeEach, describe, expect, it, vi } from "vitest";

import { storyAfterSignIn } from "./storyAfterSignIn";

beforeEach(() => {
  window.sessionStorage.clear();
});

describe("storyAfterSignIn", () => {
  it("holds the last story kept, until that story is open again", () => {
    expect(storyAfterSignIn.read()).toBeNull();
    storyAfterSignIn.keep("abc12");
    storyAfterSignIn.keep("def34");
    storyAfterSignIn.clear("abc12");
    expect(storyAfterSignIn.read()).toBe("def34");

    storyAfterSignIn.clear("def34");

    expect(storyAfterSignIn.read()).toBe("");
  });

  it("forgets whichever story it holds, once the user's data is deleted", () => {
    storyAfterSignIn.keep("abc12");

    storyAfterSignIn.forget();

    expect(storyAfterSignIn.read()).toBe("");
  });

  // Pins that a browser which refuses storage still lets its reader sign in: they land on the home page.
  it("holds nothing in a browser that refuses storage", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });

    storyAfterSignIn.keep("abc12");

    expect(storyAfterSignIn.read()).toBeNull();
    vi.restoreAllMocks();
  });
});
