/** What a settings group says and offers. */
export interface SettingsGroupContent {
  /** The first thing said, where it isn't about the action. */
  lead: { text: string; is: "answer" | "loading" | "failure" } | null;
  notes: readonly string[];
  /** `press` tells one action from another. `labels` is every label it can take, so that its size can hold still. */
  action: { press: string; label: string; labels: readonly string[]; busy: boolean } | null;
  /** Why the action didn't work. */
  problem: string | null;
}

export function notesText({ notes }: SettingsGroupContent): string {
  return notes.join(" ");
}
