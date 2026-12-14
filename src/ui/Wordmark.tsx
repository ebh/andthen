import { H1 } from "tamagui";
import { RouteLink } from "./RouteLink";
import { wordmarkStyle } from "./textStyles";

/** The app's name and the page's `h1`: a link home. */
export function Wordmark() {
  return (
    <H1>
      <RouteLink href="/" {...wordmarkStyle} color="color">
        And then…
      </RouteLink>
    </H1>
  );
}
