import { XStack } from "tamagui";

import { Chevron } from "./Chevron";
import { RouteLink } from "./RouteLink";

/** The way back to the home page's list. The arrow sits beside the link, so the link's name is "Your stories". */
export function YourStoriesLink() {
  return (
    <XStack items="center" gap={6} minH="32px touchable:44px">
      <Chevron to="left" size={11} />
      <RouteLink
        href="/"
        color="muted hover:color"
        py="0px touchable:12px"
        fontSize={15}
        textDecorationLine="none"
      >
        Your stories
      </RouteLink>
    </XStack>
  );
}
