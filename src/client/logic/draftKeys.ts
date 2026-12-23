import { isSubmitChord } from "./submitChord";

export type DraftKeyAction = "add" | "start-paragraph" | "join-paragraph" | "restore";

interface DraftKeyFacts {
  caretAtStart: boolean;
  startsParagraph: boolean;
  suggestionUnchanged: boolean;
}

/** Takes undo over from the browser, which forgets text that code has replaced. */
export function draftKeyAction(event: unknown, facts: DraftKeyFacts): DraftKeyAction | null {
  if (isSubmitChord(event)) {
    return "add";
  }

  const key = property(event, "key");
  const withCommand = property(event, "metaKey") === true || property(event, "ctrlKey") === true;
  if (withCommand) {
    return key === "z" && property(event, "shiftKey") !== true && facts.suggestionUnchanged
      ? "restore"
      : null;
  }
  if (facts.caretAtStart && key === "Enter" && !facts.startsParagraph) {
    return "start-paragraph";
  }

  return facts.caretAtStart && key === "Backspace" && facts.startsParagraph
    ? "join-paragraph"
    : null;
}

function property(target: unknown, name: string): unknown {
  return typeof target === "object" && target !== null ? Reflect.get(target, name) : undefined;
}
