/** Where a piece of text is bound for. */
export type FilteredTextType = "passage" | "opening" | "display_name" | "suggestion";

export type ContentFilter = (input: {
  type: FilteredTextType;
  text: string;
}) => Promise<"allowed" | "refused">;
