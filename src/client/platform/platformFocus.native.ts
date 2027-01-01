import { AccessibilityInfo } from "react-native";

interface Focusable {
  focus: () => void;
}

/** VoiceOver keeps its own place on the page, and nothing but a text field takes focus in a store app. */
export function focusInPlace(_target: unknown): void {}

export function focusOrAnnounce(target: unknown, text: string): void {
  if (target !== null) {
    AccessibilityInfo.announceForAccessibility(text);
  }
}

export function focusHeadingIn(_container: unknown): void {}

export function focusHeadingInIfLost(_container: unknown): void {}

export function focusSheetHeadingIfLost(): void {}

export function focusAtEnd(target: unknown): void {
  if (isFocusable(target)) {
    target.focus();
  }
}

export function selectAll(_target: unknown): void {}

export function showInList(_target: unknown): void {}

export function focusIfLost(_find: () => unknown): void {}

/** A store app can't say where focus is, and a press on a button leaves it nowhere. */
export function focusIsLostOrOn(_id: string): boolean {
  return true;
}

export function focusStaysIn(_event: unknown, _places: readonly unknown[]): boolean {
  return false;
}

export function focused(): unknown {
  return null;
}

export function focusByIdIfLost(_id: string): void {}

export function focusById(_id: string): void {}

function isFocusable(target: unknown): target is Focusable {
  return (
    typeof target === "object" &&
    target !== null &&
    "focus" in target &&
    typeof target.focus === "function"
  );
}
