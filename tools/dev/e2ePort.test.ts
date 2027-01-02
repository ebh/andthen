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
    const offerPort = (): number => offers.shift() ?? 0;

    expect(await freePort(offerPort, (port) => Promise.resolve(port === 50003))).toBe(50003);
  });

  // Pins that the system can't give the port to another program between the choice and the server's
  // start. The migration step's own server could get it, and Playwright would take its 403 as ready.
  it("offers only ports that the system never gives out", async () => {
    const offered: number[] = [];
    const isFree = (port: number): Promise<boolean> => {
      offered.push(port);

      return Promise.resolve(offered.length === 1000);
    };

    await freePort(undefined, isFree);

    expect(Math.min(...offered)).toBeGreaterThanOrEqual(20_000);
    expect(Math.max(...offered)).toBeLessThan(32_768);
  });

  it("gives a port that nothing listens on", async () => {
    expect(await isPortFree(await freePort())).toBe(true);
  });
});
