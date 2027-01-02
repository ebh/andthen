import { afterEach, describe, expect, it, vi } from "vitest";

import { deviceStorage } from "./platformDeviceStorage";

afterEach(() => {
  window.localStorage.clear();
});

it("hears another tab change or clear a key, until it is told to stop", () => {
  const listener = vi.fn<() => void>();
  const stop = deviceStorage.onChangedElsewhere?.("drafts", listener);

  window.dispatchEvent(new StorageEvent("storage", { key: "other" }));
  expect(listener).not.toHaveBeenCalled();
  window.dispatchEvent(new StorageEvent("storage", { key: "drafts" }));
  window.dispatchEvent(new StorageEvent("storage", { key: null }));
  expect(listener).toHaveBeenCalledTimes(2);

  stop?.();
  window.dispatchEvent(new StorageEvent("storage", { key: "drafts" }));
  expect(listener).toHaveBeenCalledTimes(2);
});

// jsdom has no way to hold a page back, so the events say it did.
function leavePage() {
  window.dispatchEvent(new Event("pagehide"));
}

function showPage(persisted: boolean) {
  const shown = new Event("pageshow");
  Object.defineProperty(shown, "persisted", { value: persisted });
  window.dispatchEvent(shown);
}

describe("a page the browser held back, and shows again", () => {
  // Pins that the Back button doesn't bring back a page that missed a change made in another tab.
  it("hears of a change it missed", () => {
    const listener = vi.fn<() => void>();
    const stop = deviceStorage.onChangedElsewhere?.("drafts", listener);

    leavePage();
    window.localStorage.setItem("drafts", "missed");
    showPage(false);
    expect(listener).not.toHaveBeenCalled();
    showPage(true);
    expect(listener).toHaveBeenCalledOnce();

    stop?.();
    leavePage();
    window.localStorage.setItem("drafts", "after it was told to stop");
    showPage(true);
    expect(listener).toHaveBeenCalledOnce();
  });

  // Pins that typed words, and reports turned off, last where the browser refuses to store them: a
  // page told of a change reads what is stored, and would lose both.
  it("hears nothing when nothing was stored since", () => {
    const listener = vi.fn<() => void>();
    window.localStorage.setItem("drafts", "stored before");
    const stop = deviceStorage.onChangedElsewhere?.("drafts", listener);

    leavePage();
    showPage(true);
    expect(listener).not.toHaveBeenCalled();
    stop?.();
  });
});
