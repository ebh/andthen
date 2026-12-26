import { XStack } from "tamagui";

import { Chevron } from "./Chevron";
import { RouteLink } from "./RouteLink";

/** The way back to the home page's list. The arrow is hidden from a screen reader, so the link's name is "Your stories". */
export function YourStoriesLink() {
  return (
    <XStack items="center" minH="32px touchable:44px">
      <RouteLink
        href="/"
        color="muted hover:color"
        display="flex"
        items="center"
        gap={6}
        py="0px touchable:12px"
        fontSize={15}
        textDecorationLine="none"
      >
        <Chevron to="left" size={11} />
        Your stories
      </RouteLink>
    </XStack>
  );
}
