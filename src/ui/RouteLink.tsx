import { Link } from "expo-router";
import type { ComponentProps } from "react";
import { Anchor } from "tamagui";

export type RouteLinkProps = Omit<ComponentProps<typeof Anchor>, "href"> & { href: string };

/** A link to a route of the app. `RouteLink.native.tsx` takes over in the store apps. */
export function RouteLink({ href, ...anchorProps }: RouteLinkProps) {
  return (
    <Link href={href} asChild>
      <Anchor {...anchorProps} />
    </Link>
  );
}
