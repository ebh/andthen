import type { ContentFilter, FilteredTextType } from "../contentFilter/contentFilter";
import { TextNotAllowedError } from "../http/http";

/** Text a person typed, which is saved only once the content filter allows it. */
export type TypedTextType = Exclude<FilteredTextType, "suggestion">;

const REQUEST_FIELDS = {
  opening: "opening",
  display_name: "displayName",
  passage: undefined,
} as const;

/** Throws `text_not_allowed` when the content filter refuses `text`. */
export async function requireAllowedText(
  filter: ContentFilter,
  type: TypedTextType,
  text: string,
): Promise<void> {
  if ((await filter({ type, text })) === "refused") {
    throw new TextNotAllowedError(REQUEST_FIELDS[type]);
  }
}

/** The suggestions the content filter allows, in the order given. */
export async function allowedSuggestions(
  filter: ContentFilter,
  suggestions: readonly string[],
): Promise<string[]> {
  const verdicts = await Promise.all(
    suggestions.map((text) => filter({ type: "suggestion", text })),
  );

  return suggestions.filter((_text, index) => verdicts[index] === "allowed");
}
