import { describe, expect, it } from "vitest";

import { claimE2ePort, e2ePort, freePort } from "./e2ePort.ts";
import { isPortFree } from "./isPortFree.ts";

describe("claimE2ePort", () => {
  it("picks a port and leaves it in the environment for the Playwright workers", async () => {
    const env: NodeJS.ProcessEnv = {};

    expect(await claimE2ePort(env, () => Promise.resolve(50123))).toBe(50123);
    expect(e2ePort(env)).toBe(50123);
  });

  it("keeps a port already set, without picking another", async () => {
    const env: NodeJS.ProcessEnv = { E2E_PORT: "4173" };

    expect(await claimE2ePort(env, () => Promise.reject(new Error("picked")))).toBe(4173);
  });

  it.each(["", "abc", "0", "70000", "80.5"])("rejects %j as a port", async (value) => {
    await expect(claimE2ePort({ E2E_PORT: value })).rejects.toThrow("E2E_PORT");
  });
});

describe("freePort", () => {
  it("passes over an offered port that something already holds", async () => {
    const offers = [50001, 50002, 50003];
    const offerPort = (): Promise<number> => Promise.resolve(offers.shift() ?? 0);

    expect(await freePort(offerPort, (port) => Promise.resolve(port === 50003))).toBe(50003);
  });

  it("gives a port from the system that nothing listens on", async () => {
    expect(await isPortFree(await freePort())).toBe(true);
  });
});
