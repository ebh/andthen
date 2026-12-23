import { createStore, type Store } from "../services/store";

const EVENTS = ["selectionchange", "focusin", "focusout"] as const;

const caret = createStore<number | null>(null, () => {
  for (const event of EVENTS) {
    document.addEventListener(event, readCaret);
  }

  return () => {
    for (const event of EVENTS) {
      document.removeEventListener(event, readCaret);
    }
  };
});

/** React Native Web reports the caret only when text is selected, not when the caret moves. */
export const focusedCaret: Store<number | null> = caret;

function readCaret(): void {
  const { activeElement } = document;
  caret.update(() =>
    activeElement instanceof HTMLTextAreaElement ? activeElement.selectionEnd : null,
  );
}
