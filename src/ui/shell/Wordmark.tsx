import { H1 } from "tamagui";
import { RouteLink } from "./RouteLink";
import { wordmarkStyle } from "./textStyles";

/** The app's name and the page's `h1`: a link home, unless there is nowhere to go. */
export function Wordmark({ isLink = true }: { isLink?: boolean }) {
  return (
    <H1 {...wordmarkStyle}>
      {isLink ? (
        <RouteLink href="/" {...wordmarkStyle} color="color">
          And then…
        </RouteLink>
      ) : (
        "And then…"
      )}
    </H1>
  );
}
