import { focusInPlace } from "../../client/platform/platformFocus";
import { legalDocumentOpened } from "../../client/services/legalDocumentOpened";
import { RouteLink } from "./RouteLink";

let returning = false;

/** Call as the settings page goes, so that the link to it takes focus back if it is next on show. */
export function noteSettingsLeft(): void {
  returning = true;
}

/** The way to the settings page, in a browser. A store app has a button in its header. */
export function SettingsLink() {
  return (
    <RouteLink
      ref={focusOnReturn}
      href="/settings"
      color="color"
      py="3"
      // Room for the focus ring, which leaves the words where they are.
      px="1"
      mx="-1"
      fontSize={15}
      lineHeight="22px"
      fontWeight="600"
      textDecorationLine="none hover:underline"
      rounded={4}
    >
      Settings
    </RouteLink>
  );
}

// Outside the component, so that it runs as the link comes and not on each render.
function focusOnReturn(link: unknown): void {
  if (link === null) {
    return;
  }

  // A visit that starts from here is not the way back from a legal document.
  legalDocumentOpened.forget();
  if (returning) {
    returning = false;
    focusInPlace(link);
  }
}
