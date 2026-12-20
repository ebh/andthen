import { Text, XStack } from "tamagui";

import { RouteLink } from "../shell/RouteLink";

/** The way back to the home page's list. The arrow sits beside the link, not in it, so the link's name is "Your stories". */
export function YourStoriesLink() {
  return (
    <XStack items="center">
      <Text aria-hidden>← </Text>
      <RouteLink href="/">Your stories</RouteLink>
    </XStack>
  );
}
