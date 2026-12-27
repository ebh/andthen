import { z } from "zod";

export type Appearance = z.infer<typeof appearanceSchema>;

export const DEFAULT_APPEARANCE = "system";

const appearanceSchema = z.enum(["system", "light", "dark"]);

export const APPEARANCE_CHOICES: readonly { value: Appearance; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

/** What `text` names, or the default for anything that names none. */
export function appearanceFrom(text: string | null): Appearance {
  return appearanceSchema.catch(DEFAULT_APPEARANCE).parse(text);
}
