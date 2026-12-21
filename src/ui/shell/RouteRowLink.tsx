import type { ReactNode } from "react";

import { RouteLink } from "./RouteLink";

export interface RouteRowLinkProps {
  href: string;
  children: ReactNode;
}

/**
 * A link to a route of the app that fills its row and holds blocks, such as a list row.
 * `RouteRowLink.native.tsx` takes over in the store apps.
 */
export function RouteRowLink({ href, children }: RouteRowLinkProps) {
  return (
    <RouteLink href={href} textDecorationLine="none" py="0" flex={1}>
      {children}
    </RouteLink>
  );
}
