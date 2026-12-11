import type { ReactNode } from "react";

/** A browser window has no status bar or home indicator to keep clear of. */
export function SafeAreaFrame({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
