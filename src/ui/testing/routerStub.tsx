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

let isFocused = true;

/** Says whether the screen is the one the router shows. A test that sets false sets it back. */
export function setFocused(focused: boolean): void {
  isFocused = focused;
}

/** Covers every mounted screen and comes back to it, as the native stack does. */
export function refocus(): void {
  for (const type of ["blur", "focus"] as const) {
    for (const listener of screenListeners[type]) {
      listener();
    }
  }
}

interface LinkChildProps {
  href?: string;
  style?: object;
  onPress?: () => void;
}

interface LinkProps {
  href: string;
  onPress?: () => void;
  children: ReactElement<LinkChildProps>;
}

/** What `useLocalSearchParams` returns; a test sets the route's parameters here. */
export const params: { [name: string]: string } = {};

/**
 * Stands in for `expo-router` in component tests, which have no navigation container.
 * `Link` does to its child what `asChild` does: it hands over its `href` and a press that opens it,
 * which is recorded as a `push`. The child's own `onPress` runs first, then the link's.
 * It also spreads the child's `style`, so a function is lost.
 */
export const routerStub = {
  Link: ({ href, onPress, children }: LinkProps) => {
    const { style, onPress: onChildPress } = children.props;

    return cloneElement(children, {
      href,
      ...(style !== undefined && { style: { ...style } }),
      onPress: () => {
        onChildPress?.();
        onPress?.();
        push(href);
      },
    });
  },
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
    isFocused: () => isFocused,
  }),
  /** A test renders one screen, which is always the focused one. */
  useIsFocused: () => true,
  useLocalSearchParams: () => params,
};
