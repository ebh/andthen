import { z } from "zod";

import { cleanErrorProperties } from "../../shared/errorReport";

/** An event as PostHog's libraries hand it over just before they send it. */
interface OutgoingEvent {
  event: string;
  properties?: object;
}

/**
 * What goes to PostHog in place of `event`: an error report, cleaned, or null for anything else.
 * The libraries also make events about how the app is used, and nobody has agreed to those.
 */
export function outgoingErrorReport<Event extends OutgoingEvent>(
  event: Event | null,
  source: "web" | "store-app",
): (Omit<Event, "properties"> & { properties: ReturnType<typeof cleanErrorProperties> }) | null {
  if (event?.event !== "$exception") {
    return null;
  }

  return {
    ...event,
    properties: cleanErrorProperties({
      ...event.properties,
      source,
      // PostHog otherwise works out a rough location from the IP address.
      $geoip_disable: true,
    }),
  };
}

function parseProjectToken(value: unknown): string | null {
  const parsed = z.string().min(1).safeParse(value);

  return parsed.success ? parsed.data : null;
}

/**
 * Starts error reports in a build that names a PostHog project. Production builds alone do. Never
 * throws, because the app loads after it.
 */
export function startErrorReporting(
  projectToken: unknown,
  start: (projectToken: string) => void,
): void {
  const token = parseProjectToken(projectToken);
  if (token === null) {
    return;
  }

  try {
    start(token);
  } catch (failure) {
    console.error("Error reports not started", failure);
  }
}
