import { cloneElement } from "react";
import type { ReactElement } from "react";
import { vi } from "vitest";

/** Records what a page asks the router to open. */
export const push = vi.fn<(path: string) => void>();

/** Records the page a route is swapped for. */
export const replace = vi.fn<(path: string) => void>();

/** Records the page a route is dismissed back to. */
export const dismissTo = vi.fn<(path: string) => void>();

const screenListeners = { focus: new Set<() => void>(), blur: new Set<() => void>() };

/** Covers every mounted screen and comes back to it, as the native stack does. */
export function refocus(): void {
  for (const type of ["blur", "focus"] as const) {
    for (const listener of screenListeners[type]) {
      listener();
    }
  }
}

interface LinkProps {
  href: string;
  onPress?: () => void;
  children: ReactElement<{ href?: string; onPress?: () => void }>;
}

/** What `useLocalSearchParams` returns; a test sets the route's parameters here. */
export const params: { [name: string]: string } = {};

/**
 * Stands in for `expo-router` in component tests, which have no navigation container.
 * `Link` only hands its `href` and `onPress` to its child, as `asChild` does.
 */
export const routerStub = {
  Link: ({ href, onPress, children }: LinkProps) =>
    cloneElement(children, { href, ...(onPress !== undefined && { onPress }) }),
  /** Records the redirect as a `replace`, as the router would swap the page. */
  Redirect: ({ href }: { href: string }) => {
    replace(href);

    return null;
  },
  useRouter: () => ({ push, replace, dismissTo }),
  useNavigation: () => ({
    addListener: (type: "focus" | "blur", listener: () => void) => {
      screenListeners[type].add(listener);

      return () => {
        screenListeners[type].delete(listener);
      };
    },
    isFocused: () => true,
  }),
  /** A test renders one screen, which is always the focused one. */
  useIsFocused: () => true,
  useLocalSearchParams: () => params,
};
