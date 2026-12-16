/** True for ⌘↵ and Ctrl+Enter, which add the passage on the web. A phone's key events never carry them. */
export function isSubmitChord(event: unknown): boolean {
  if (typeof event !== "object" || event === null) {
    return false;
  }
  const key = "key" in event ? event.key : undefined;
  const meta = "metaKey" in event ? event.metaKey : undefined;
  const ctrl = "ctrlKey" in event ? event.ctrlKey : undefined;

  return key === "Enter" && (meta === true || ctrl === true);
}
