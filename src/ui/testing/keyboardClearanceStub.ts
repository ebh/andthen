import { vi } from "vitest";

/** Records what a page tells the hook that keeps its passage field above the on-screen keyboard. */
export const keyboardClearance = {
  onFocus: vi.fn<() => void>(),
  onBlur: vi.fn<() => void>(),
  onType: vi.fn<(text: string) => void>(),
  onCaretMove: vi.fn<(caret: number) => void>(),
  onTargetLayout: vi.fn<(event: unknown, text: string) => void>(),
};

/** Stands in for `useKeepAboveKeyboard`, whose own tests cover where it scrolls. */
export const keyboardClearanceModule = { useKeepAboveKeyboard: () => keyboardClearance };
