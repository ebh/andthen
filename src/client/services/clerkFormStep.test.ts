import { afterEach, describe, expect, it, vi } from "vitest";

import { clerkFormStep, currentClerkFormStep, followClerkFormStep } from "./clerkFormStep";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubWindow(hash: string): EventTarget {
  const page = Object.assign(new EventTarget(), { location: { hash } });
  vi.stubGlobal("window", page);

  return page;
}

describe("clerkFormStep", () => {
  it.each([
    ["", "start"],
    ["#", "start"],
    ["#/", "start"],
    ["#/create", "password"],
    ["#create", "password"],
    ["#/create?redirect_url=%2F", "password"],
    ["#/factor-one", "code"],
    ["#/create/verify-email-address", "code"],
    ["#/factor-two", "other"],
    ["#/create/continue", "other"],
    ["#/x/create", "other"],
  ])("reads %s as the %s step", (hash, step) => {
    expect(clerkFormStep(hash)).toBe(step);
  });

  it("reads the step from the address", () => {
    stubWindow("#/factor-one");

    expect(currentClerkFormStep()).toBe("code");
  });
});

describe("followClerkFormStep", () => {
  it.each(["hashchange", "popstate"])("tells the listener on %s until it stops", (type) => {
    const page = stubWindow("");
    const listener = vi.fn<() => void>();

    const stop = followClerkFormStep(listener);
    page.dispatchEvent(new Event(type));
    stop();
    page.dispatchEvent(new Event(type));

    expect(listener).toHaveBeenCalledOnce();
  });
});
