import type { SettingsGroupContent } from "./settingsGroup";

const WHAT_IT_IS =
  "An error report says what went wrong in the app, so that it can be fixed. It can include words that were on your screen.";

/** What Settings says under the error reports switch. `reach` says what the switch covers. */
export function errorReportsContent(
  { isOn, isKept }: { isOn: boolean; isKept: boolean },
  reach: string,
): SettingsGroupContent {
  return {
    lead: null,
    // The problem takes the place of the last note, so that it is near the switch and little moves.
    notes: isKept ? [WHAT_IT_IS, reach] : [WHAT_IT_IS],
    action: null,
    problem: isKept
      ? null
      : `Couldn’t save your choice. Error reports turn ${isOn ? "off" : "on"} again next time you visit.`,
  };
}
