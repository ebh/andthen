import type { TurnAlerts } from "../services/turnAlerts";

/** The browser has no app to push to. The store apps get `platformTurnAlerts.native.ts`. */
export function appTurnAlerts(): TurnAlerts | undefined {
  return undefined;
}
