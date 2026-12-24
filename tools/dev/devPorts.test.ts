import { describe, expect, it } from "vitest";

import {
  chooseDevPorts,
  DEFAULT_DEV_PORTS,
  originOf,
  parseDevPorts,
  WRANGLER_STATE_DIR,
  wranglerDevArgs,
  type DevPorts,
} from "./devPorts.ts";

const busy =
  (...ports: number[]) =>
  (port: number): Promise<boolean> =>
    Promise.resolve(!ports.includes(port));

describe("chooseDevPorts", () => {
  it("uses every default when all are free", async () => {
    expect(await chooseDevPorts(busy())).toEqual(DEFAULT_DEV_PORTS);
  });

  it("moves a server to the next free port when its default is taken", async () => {
    const ports = await chooseDevPorts(busy(5173, 5174, 8787));

    expect(ports).toEqual({ ...DEFAULT_DEV_PORTS, proxy: 5175, worker: 8788 });
  });

  it("never gives two servers the same port", async () => {
    const defaults: DevPorts = {
      proxy: 3000,
      worker: 3000,
      metro: 3001,
      inspector: 3000,
      workerHttps: 3000,
    };

    const ports = await chooseDevPorts(busy(), defaults);

    expect(ports).toEqual({
      proxy: 3000,
      worker: 3001,
      metro: 3002,
      inspector: 3003,
      workerHttps: 3004,
    });
  });

  it("gives up after a hundred ports past the default", async () => {
    await expect(chooseDevPorts(() => Promise.resolve(false))).rejects.toThrow(
      "No free port for the proxy from 5173 upwards.",
    );
  });

  it("still tries the hundredth port past the default", async () => {
    const ports = await chooseDevPorts((port) => Promise.resolve(port >= 5273));

    expect(ports.proxy).toBe(5273);
  });

  it("stops at the last port number", async () => {
    await expect(
      chooseDevPorts(() => Promise.resolve(false), { ...DEFAULT_DEV_PORTS, proxy: 65535 }),
    ).rejects.toThrow("from 65535 upwards");
  });
});

describe("parseDevPorts", () => {
  it("reads back what was written", () => {
    expect(parseDevPorts(JSON.stringify(DEFAULT_DEV_PORTS))).toEqual(DEFAULT_DEV_PORTS);
  });

  it.each([
    ["a missing server", '{"proxy":1,"worker":2,"metro":3,"inspector":4}'],
    ["a port out of range", '{"proxy":1,"worker":2,"metro":3,"inspector":4,"workerHttps":70000}'],
    [
      "a port that is not whole",
      '{"proxy":1.5,"worker":2,"metro":3,"inspector":4,"workerHttps":5}',
    ],
    ["an unknown key", '{"proxy":1,"worker":2,"metro":3,"inspector":4,"workerHttps":5,"extra":6}'],
  ])("rejects %s", (_name, text) => {
    expect(() => parseDevPorts(text)).toThrow(/./);
  });
});

describe("wranglerDevArgs", () => {
  const ports: DevPorts = { proxy: 1, worker: 2, metro: 3, inspector: 4, workerHttps: 5 };

  it("gives wrangler its own port, inspector port and state folder", () => {
    expect(wranglerDevArgs(ports, false)).toEqual([
      "exec",
      "wrangler",
      "dev",
      "--local",
      "--config",
      "wrangler.jsonc",
      "--port",
      "2",
      "--inspector-port",
      "4",
      "--persist-to",
      WRANGLER_STATE_DIR,
    ]);
  });

  it("leaves out --local when the AI binding is remote", () => {
    expect(wranglerDevArgs(ports, true)).not.toContain("--local");
  });
});

describe("originOf", () => {
  it("names the port on localhost", () => {
    expect(originOf(8787)).toBe("http://localhost:8787");
  });
});
