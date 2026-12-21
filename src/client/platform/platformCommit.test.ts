import { describe, expect, it, vi } from "vitest";

import { updateThen } from "./platformCommit.native";

describe("updateThen in a store app", () => {
  // Pins the order focus depends on: the update first, then whatever it queued in a microtask,
  // which is where React commits a press, and only then the next step.
  it("runs the next step after the microtasks the update queued", async () => {
    const steps: string[] = [];
    const next = vi.fn<() => void>(() => steps.push("next"));

    updateThen(() => {
      steps.push("update");
      queueMicrotask(() => steps.push("commit"));
    }, next);

    expect(next).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(steps).toEqual(["update", "commit", "next"]);
    });
  });
});
