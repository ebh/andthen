import { cloneElement, useEffect } from "react";
import type { ReactElement } from "react";
import { vi } from "vitest";

/** Records what a page asks the router to open. */
export const push = vi.fn<(path: string) => void>();

/** Records the page a route is swapped for. */
export const replace = vi.fn<(path: string) => void>();

/** Records the page a route is dismissed back to. */
export const dismissTo = vi.fn<(path: string) => void>();

const focusCallbacks = new Set<() => void>();

/** Focuses every mounted screen again, as going back to it in the native stack does. */
export function refocus(): void {
  for (const callback of focusCallbacks) {
    callback();
  }
}

/** What `useLocalSearchParams` returns; a test sets the route's parameters here. */
export const params: { [name: string]: string } = {};

/**
 * Stands in for `expo-router` in component tests, which have no navigation container.
 * `Link` only hands its `href` to its child, as `asChild` does.
 */
export const routerStub = {
  Link: ({ href, children }: { href: string; children: ReactElement<{ href?: string }> }) =>
    cloneElement(children, { href }),
  /** Records the redirect as a `replace`, as the router would swap the page. */
  Redirect: ({ href }: { href: string }) => {
    replace(href);

    return null;
  },
  useRouter: () => ({ push, replace, dismissTo }),
  /** Runs the callback when the screen mounts, as a focused screen does; `refocus` runs it again. */
  useFocusEffect: (callback: () => void) => {
    useEffect(() => {
      focusCallbacks.add(callback);
      callback();

      return () => {
        focusCallbacks.delete(callback);
      };
    }, [callback]);
  },
  /** A test renders one screen, which is always the focused one. */
  useIsFocused: () => true,
  useLocalSearchParams: () => params,
};
