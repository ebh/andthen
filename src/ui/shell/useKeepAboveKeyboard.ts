interface KeyboardClearance {
  onFocus: () => void;
  onBlur: () => void;
  onTargetLayout: (event: unknown, text: string) => void;
}

const BROWSER_DOES_IT: KeyboardClearance = {
  onFocus: () => undefined,
  onBlur: () => undefined,
  onTargetLayout: () => undefined,
};

/** `SafeAreaFrame` ends the page at a phone's keyboard in a browser, and brings the field into view. */
export function useKeepAboveKeyboard(_target: unknown): KeyboardClearance {
  return BROWSER_DOES_IT;
}
