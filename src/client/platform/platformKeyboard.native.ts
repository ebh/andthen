import { Keyboard, type KeyboardMetrics } from "react-native";

import { createStore, type Store } from "../services/store";

// With a hardware keyboard an iPad still reports a "keyboard": the thin bar of shortcuts.
const SHORTCUT_BAR_MAX_HEIGHT = 150;

const height = createStore(0, () => {
  // The keyboard can open or close while no page listens, such as between two stories.
  readHeight(Keyboard.metrics());
  const listeners = [
    Keyboard.addListener("keyboardWillShow", ({ endCoordinates }) => {
      readHeight(endCoordinates);
    }),
    Keyboard.addListener("keyboardWillChangeFrame", ({ endCoordinates }) => {
      readHeight(endCoordinates);
    }),
    Keyboard.addListener("keyboardWillHide", closed),
    // A page that opens while the keyboard is closing hears only this one.
    Keyboard.addListener("keyboardDidHide", closed),
  ];

  return () => {
    for (const listener of listeners) {
      listener.remove();
    }
  };
});

export const keyboardHeight: Store<number> = height;

function closed(): void {
  height.update(() => 0);
}

function readHeight(metrics: KeyboardMetrics | null | undefined): void {
  const shown = metrics?.height ?? 0;
  height.update(() => (shown > SHORTCUT_BAR_MAX_HEIGHT ? shown : 0));
}
