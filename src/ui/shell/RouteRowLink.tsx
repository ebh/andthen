import type { ReactNode } from "react";

import { BUTTON_CORNER } from "./buttonStyles";
import { RouteLink } from "./RouteLink";

export interface RouteRowLinkProps {
  href: string;
  children: ReactNode;
  /** For a link that holds what looks like a button, so that its focus ring and its press do too. */
  isButton?: boolean;
}

/**
 * A link to a route of the app that fills its row and holds blocks, such as a list row.
 * `RouteRowLink.native.tsx` takes over in the store apps.
 */
export function RouteRowLink({ href, children, isButton = false }: RouteRowLinkProps) {
  return (
    <RouteLink
      href={href}
      textDecorationLine="none"
      py="0"
      flex={1}
      rounded={isButton ? BUTTON_CORNER : 0}
    >
      {children}
    </RouteLink>
  );
}
