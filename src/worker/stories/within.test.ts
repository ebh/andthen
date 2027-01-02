import { describe, expect, it, vi } from "vitest";

import { within } from "./within";

describe("within", () => {
  it("gives the answer that arrives in time, and stops its clock", async () => {
    vi.useFakeTimers();

    await expect(within(Promise.resolve("opening"), 1000)).resolves.toBe("opening");

    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it("passes on a failure", async () => {
    await expect(within(Promise.reject(new Error("no database")), 1000)).rejects.toThrow(
      "no database",
    );
  });

  it("gives up once the time has passed", async () => {
    vi.useFakeTimers();
    const answer = within(new Promise(() => undefined), 1000).catch(String);

    await vi.advanceTimersByTimeAsync(1000);

    expect(await answer).toBe("Error: No answer within 1000 ms");
    vi.useRealTimers();
  });
});
