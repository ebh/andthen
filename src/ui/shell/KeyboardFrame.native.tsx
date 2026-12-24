import type { ReactNode } from "react";
import { KeyboardAvoidingView } from "react-native";

const FILLS_THE_SCREEN = { flex: 1 } as const;

/**
 * Fills the screen down to the on-screen keyboard. `KeyboardAvoidingView` takes its place within its
 * parent for its place on the screen, so the page must start at the top of the screen, under a
 * see-through header.
 */
export function KeyboardFrame({ children }: { children: ReactNode }) {
  return (
    <KeyboardAvoidingView behavior="padding" style={FILLS_THE_SCREEN}>
      {children}
    </KeyboardAvoidingView>
  );
}
