import type { TurnAlertsMessages } from "./platformTurnAlertsMessages";

/** What the switch for turn alerts says in a store app, where there is no home screen to add it to. */
export const turnAlertsMessages: TurnAlertsMessages = {
  // A store app is already installed, so it never reaches the state that asks for an install.
  needsInstall: null,
  blocked: "Notifications are off for this app. Turn them on in Settings, under Notifications.",
  turnOnFailed: "Notifications couldn’t be turned on. Check your connection and try again.",
  turnOffFailed: "Notifications couldn’t be turned off. Check your connection and try again.",
};
