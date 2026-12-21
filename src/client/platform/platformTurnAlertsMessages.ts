/** The words of the turn alerts switch. `needsInstall` is null where there is no home screen to add the app to. */
export interface TurnAlertsMessages {
  needsInstall: string | null;
  blocked: string;
  turnOnFailed: string;
  turnOffFailed: string;
}

/** What the switch for turn alerts says in the browser. The store apps get `platformTurnAlertsMessages.native.ts`. */
export const turnAlertsMessages: TurnAlertsMessages = {
  needsInstall:
    "To get notified, add this app to your Home Screen: tap Share (under ⋯ on newer iPhones), then Add to Home Screen.",
  blocked: "Notifications are blocked in this browser’s settings.",
  turnOnFailed: "Notifications couldn’t be turned on in this browser. Try again.",
  turnOffFailed: "Notifications couldn’t be turned off in this browser. Try again.",
};
