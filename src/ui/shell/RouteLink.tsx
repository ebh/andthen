import { Link } from "expo-router";
import type { ComponentProps } from "react";
import { Anchor } from "tamagui";

export type RouteLinkProps = Omit<ComponentProps<typeof Anchor>, "href" | "onPress"> & {
  href: string;
  /** Runs before the route opens. */
  onPress?: () => void;
};

/** A link to a route of the app. `RouteLink.native.tsx` takes over in the store apps. */
export function RouteLink({ href, onPress, ...anchorProps }: RouteLinkProps) {
  return (
    <Link href={href} asChild {...(onPress !== undefined && { onPress })}>
      <Anchor {...anchorProps} />
    </Link>
  );
}
