import type { ReactNode } from "react";
import { KeyboardAvoidingView } from "react-native";

/**
 * Holds its content at the bottom of the page, above the on-screen keyboard. Keep it mounted and
 * put what comes and goes inside it: `KeyboardAvoidingView` learns where the keyboard is only from
 * events that arrive while it is mounted, so one that mounts as the keyboard opens stays behind it.
 */
export function AboveKeyboard({ children }: { children: ReactNode }) {
  return (
    <KeyboardAvoidingView
      behavior="padding"
      pointerEvents="box-none"
      style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
    >
      {children}
    </KeyboardAvoidingView>
  );
}
