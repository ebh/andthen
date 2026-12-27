/** How something done in the settings ended, for someone who has gone to another page. */
export interface SettingsOutcome {
  text: string;
  /** What the link to the settings says, or null when there is nothing more to see there. */
  link: string | null;
}

export const OPEN_SETTINGS = "Open Settings";
