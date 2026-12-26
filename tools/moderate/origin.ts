import { originOf, parseDevPorts, PORTS_FILE } from "../dev/devPorts.ts";
import type { Environment } from "./commands.ts";

export const PRODUCTION_ORIGIN = "https://app.andthen.page";

/** The preview Worker's address holds the account's subdomain, which is not in the repo. */
export const PREVIEW_ORIGIN_VARIABLE = "MODERATION_PREVIEW_ORIGIN";

export type Origin = { type: "found"; origin: string } | { type: "missing"; message: string };

export interface OriginSources {
  env: Record<string, string | undefined>;
  /** The text of `.local/ports.json`, or null when there is none. */
  readPorts: () => string | null;
}

/** Where to send the secret for an environment. Only the local one may be plain HTTP. */
export function originFor(environment: Environment, sources: OriginSources): Origin {
  if (environment === "production") {
    return { type: "found", origin: PRODUCTION_ORIGIN };
  }
  if (environment === "preview") {
    return previewOrigin(sources.env[PREVIEW_ORIGIN_VARIABLE]);
  }

  try {
    return { type: "found", origin: originOf(parseDevPorts(sources.readPorts() ?? "").worker) };
  } catch {
    return {
      type: "missing",
      message: `${PORTS_FILE} is missing or unreadable. Start \`pnpm dev\` in this folder first.`,
    };
  }
}

function previewOrigin(value: string | undefined): Origin {
  const url = value !== undefined && URL.canParse(value) ? new URL(value) : null;
  // Production has no workers.dev address, so this can't be it.
  if (url !== null && url.protocol === "https:" && url.hostname.endsWith(".workers.dev")) {
    return { type: "found", origin: url.origin };
  }

  return {
    type: "missing",
    message: `Set ${PREVIEW_ORIGIN_VARIABLE} to the preview Worker’s https address on workers.dev.`,
  };
}
