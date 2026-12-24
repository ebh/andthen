import { z } from "zod";

export const DEV_SERVERS = ["proxy", "worker", "metro", "inspector", "workerHttps"] as const;

export type DevServer = (typeof DEV_SERVERS)[number];

export type DevPorts = Record<DevServer, number>;

export const DEFAULT_DEV_PORTS: DevPorts = {
  proxy: 5173,
  worker: 8787,
  metro: 8081,
  inspector: 9229,
  workerHttps: 8443,
};

export const LOCAL_DIR = ".local";
export const PORTS_FILE = `${LOCAL_DIR}/ports.json`;
export const WRANGLER_STATE_DIR = `${LOCAL_DIR}/wrangler-state`;

/** How many ports past a default to try before giving up. */
const MAX_PORT_STEPS = 100;

const MAX_PORT = 65535;

const portSchema = z.number().int().min(1).max(MAX_PORT);

export const devPortsSchema = z.strictObject({
  proxy: portSchema,
  worker: portSchema,
  metro: portSchema,
  inspector: portSchema,
  workerHttps: portSchema,
});

export function parseDevPorts(text: string): DevPorts {
  return devPortsSchema.parse(JSON.parse(text));
}

async function firstFree(
  candidates: number[],
  isFree: (port: number) => Promise<boolean>,
): Promise<number | undefined> {
  const [head, ...rest] = candidates;
  if (head === undefined) {
    return undefined;
  }

  return (await isFree(head)) ? head : firstFree(rest, isFree);
}

/**
 * Gives each server its default port when that port is free, else the next free one. No two
 * servers share a port, even when both would pick the same one.
 */
export async function chooseDevPorts(
  isFree: (port: number) => Promise<boolean>,
  defaults: DevPorts = DEFAULT_DEV_PORTS,
): Promise<DevPorts> {
  const chosen: Partial<DevPorts> = {};
  const taken = new Set<number>();
  // Each server's choice depends on the ports the earlier ones took, so they are tried in turn.
  await DEV_SERVERS.reduce(async (previous, server) => {
    await previous;
    const start = defaults[server];
    const candidates = Array.from({ length: MAX_PORT_STEPS + 1 }, (_, step) => start + step).filter(
      (port) => port <= MAX_PORT && !taken.has(port),
    );
    const found = await firstFree(candidates, isFree);
    if (found === undefined) {
      throw new Error(`No free port for the ${server} from ${start.toString()} upwards.`);
    }
    taken.add(found);
    chosen[server] = found;
  }, Promise.resolve());

  return devPortsSchema.parse(chosen);
}

export function wranglerDevArgs(ports: DevPorts, remoteAi: boolean): string[] {
  return [
    "exec",
    "wrangler",
    "dev",
    ...(remoteAi ? [] : ["--local"]),
    "--config",
    "wrangler.jsonc",
    "--port",
    ports.worker.toString(),
    "--inspector-port",
    ports.inspector.toString(),
    "--persist-to",
    WRANGLER_STATE_DIR,
  ];
}

export function originOf(port: number): string {
  return `http://localhost:${port.toString()}`;
}
