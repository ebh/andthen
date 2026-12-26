import { Anchor, isWeb } from "tamagui";

import { openLegalPage } from "../../client/platform/platformLegalPage";
import type { LegalDocumentId } from "../../shared/legalDocuments";
import { legalPageAddress } from "./legalPageAddress";
import { bodyTextStyle } from "./textStyles";

// A new tab, so that nothing typed here is lost.
const NEW_TAB = { target: "_blank", rel: "noopener noreferrer" } as const;

// At the sides for the focus ring, which leaves the words where they are.
const ROOM = { py: "3", px: "1", mx: "-1" } as const;

interface LegalLinkProps {
  id: LegalDocumentId;
  label: string;
  inline?: boolean;
  /** For a page that loses nothing when its reader leaves it and comes back. */
  sameTab?: boolean;
  /** Called as a browser follows the link. */
  onOpen?: () => void;
  linkRef?: (link: unknown) => void;
}

/**
 * A link to a legal page. The Worker serves those, so this is a full page load: an in-app link would
 * take `legal` for a story ID. A store app opens it in a browser over itself.
 */
export function LegalLink({
  id,
  label,
  inline = false,
  sameTab = false,
  onOpen,
  linkRef,
}: LegalLinkProps) {
  const openInApp = openLegalPage;
  const url = legalPageAddress(id);

  return (
    <Anchor
      {...(linkRef !== undefined && { ref: linkRef })}
      // Inside a sentence it takes that sentence's size, and no room of its own.
      {...(inline ? { fontSize: "unset", lineHeight: "unset" } : { ...bodyTextStyle, ...ROOM })}
      {...(isWeb && !sameTab && NEW_TAB)}
      // With an `href` a store app's `Anchor` also opens the system browser.
      {...(openInApp === null
        ? { href: url, ...(onOpen !== undefined && { onPress: onOpen }) }
        : {
            onPress: () => {
              openInApp(url);
            },
          })}
      color="primary"
      textDecorationLine="underline"
    >
      {label}
    </Anchor>
  );
}
