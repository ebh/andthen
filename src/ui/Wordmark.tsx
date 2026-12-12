import { H1 } from "tamagui";
import { RouteLink } from "./RouteLink";

/** The app's name and the page's `h1`: a link home. */
export function Wordmark() {
  return (
    <H1>
      <RouteLink
        href="/"
        fontFamily="story"
        fontSize="2xl"
        lineHeight="2xl"
        fontWeight="600"
        color="color"
      >
        And then…
      </RouteLink>
    </H1>
  );
}
