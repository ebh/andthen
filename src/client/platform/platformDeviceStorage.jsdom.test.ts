import { expect, it, vi } from "vitest";

import { deviceStorage } from "./platformDeviceStorage";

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
