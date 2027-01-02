import { randomInt } from "node:crypto";
import { z } from "zod";

import { isPortFree } from "./isPortFree.ts";

const portSchema = z.object({ E2E_PORT: z.coerce.number().int().min(1).max(65535) });

/** The port of this run's e2e server, from `E2E_PORT` in `env`. */
export function e2ePort(env: NodeJS.ProcessEnv): number {
  return portSchema.parse(env).E2E_PORT;
}

/**
 * Picks a free port for this run and leaves it in `E2E_PORT`, unless one is there already.
 * Playwright loads its config again in every worker process, when the server already holds the
 * port, so only the first load may pick and a port already set is not checked.
 */
export async function claimE2ePort(
  env: NodeJS.ProcessEnv,
  pickPort: () => Promise<number> = () => freePort(),
): Promise<number> {
  env["E2E_PORT"] ??= String(await pickPort());

  return e2ePort(env);
}

/**
 * A random free port. The server binds it only after the build, so "the first free one from a
 * default", as `pnpm dev` does, would give the same port to two runs started together.
 *
 * It is never one the system could give to another program in the meantime. Applying the migrations
 * before the build starts a server of its own on such a port, and that server answers the health
 * check with a 403, which Playwright takes as ready.
 */
export async function freePort(
  offerPort: () => number = portOutsideSystemRange,
  isFree: (port: number) => Promise<boolean> = isPortFree,
): Promise<number> {
  const port = offerPort();

  return (await isFree(port)) ? port : freePort(offerPort, isFree);
}

// The system gives out ports from 32768 on Linux and from 49152 on macOS. The dev servers' defaults
// are all below 20000.
function portOutsideSystemRange(): number {
  return randomInt(20_000, 32_768);
}
