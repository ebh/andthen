import { createServer } from "node:net";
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
 * A port the operating system picks. The server binds it only after the build, so "the first free
 * one from a default", as `pnpm dev` does, would give the same port to two runs started together.
 * The system checks one loopback address and the server binds both, so a port held on the other is
 * passed over.
 */
export async function freePort(
  offerPort: () => Promise<number> = portFromSystem,
  isFree: (port: number) => Promise<boolean> = isPortFree,
): Promise<number> {
  const port = await offerPort();

  return (await isFree(port)) ? port : freePort(offerPort, isFree);
}

function portFromSystem(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "localhost", () => {
      const address = server.address();
      server.close(() => {
        if (address === null || typeof address === "string") {
          reject(new Error("The operating system gave no port"));
          return;
        }
        resolve(address.port);
      });
    });
  });
}
