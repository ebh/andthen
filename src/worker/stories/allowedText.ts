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
