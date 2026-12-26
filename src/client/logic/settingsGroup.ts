/** What a settings group says and offers. */
export interface SettingsGroupContent {
  /**
   * The first thing said, where it isn't about the action. A `fact` was there all along, so a screen
   * reader isn't told of it as news.
   */
  lead: { text: string; is: "answer" | "fact" | "loading" | "failure" } | null;
  notes: readonly string[];
  /**
   * `press` tells one action from another. `labels` is every label it can take, so that its size can
   * hold still. `disabled` holds it while something else is under way. `destructive` takes away what
   * can't be had back.
   */
  action: {
    press: string;
    label: string;
    labels: readonly string[];
    busy: boolean;
    disabled?: boolean;
    destructive?: boolean;
  } | null;
  /** Why the action didn't work. */
  problem: string | null;
}

export function notesText({ notes }: SettingsGroupContent): string {
  return notes.join(" ");
}
