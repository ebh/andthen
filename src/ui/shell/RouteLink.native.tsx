import { Link } from "expo-router";
import type { ComponentProps } from "react";
import { Anchor } from "tamagui";

import type { RouteLinkProps } from "./RouteLink";

/**
 * Tamagui's native `Anchor` calls `Linking.openURL(href)` after its own `onPress`. `Link asChild`
 * gives its child both an `onPress` that navigates and a resolved `href`, so an `Anchor` that
 * keeps the `href` also asks the system to open a path such as `/sign-in` as a URL, which rejects.
 */
export function RouteLink({ href, onPress, ...anchorProps }: RouteLinkProps) {
  return (
    <Link href={href} asChild {...(onPress !== undefined && { onPress })}>
      {/* `py="3"` lifts the 20px line to 44pt, the iOS minimum touch target. */}
      <AnchorWithoutHref py="3" {...anchorProps} />
    </Link>
  );
}

function AnchorWithoutHref({ href: _href, ...anchorProps }: ComponentProps<typeof Anchor>) {
  return <Anchor {...anchorProps} />;
}
