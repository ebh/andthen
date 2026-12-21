import { PORTS_FILE } from "./devPorts.ts";

/** What to tell a person when the server at `origin` does not answer. */
export function notAnsweringMessage(name: string, origin: string): string {
  return `The ${name} at ${origin} isn't answering. Start \`pnpm dev\` in this folder; if it was stopped without cleaning up, it replaces the stale ${PORTS_FILE}.`;
}

/**
 * Throws `notAnsweringMessage` when nothing answers at `url`. Any HTTP answer counts, whatever its
 * status: the point is to tell a stale `.local/ports.json` from a server that is up.
 */
export async function assertAnswers(
  name: string,
  origin: string,
  path: string,
  fetchUrl: (url: string) => Promise<unknown> = async (url) => fetch(url),
): Promise<void> {
  try {
    await fetchUrl(`${origin}${path}`);
  } catch {
    throw new Error(notAnsweringMessage(name, origin));
  }
}
