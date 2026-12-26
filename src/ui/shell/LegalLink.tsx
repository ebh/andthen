import { Anchor, isWeb } from "tamagui";

import { openLegalPage } from "../../client/platform/platformLegalPage";
import { storeAppConnection } from "../../client/platform/storeAppConnection";
import { legalPageUrl } from "../../shared/legalPageUrl";
import type { LegalDocumentId } from "../../shared/legalDocuments";
import { bodyTextStyle } from "./textStyles";

// A new tab, so that nothing typed here is lost.
const NEW_TAB = { target: "_blank", rel: "noopener noreferrer" } as const;

interface LegalLinkProps {
  id: LegalDocumentId;
  label: string;
  inline?: boolean;
}

/**
 * A link to a legal page. The Worker serves those, so this is a full page load: an in-app link would
 * take `legal` for a story ID. A store app opens it in a browser over itself.
 */
export function LegalLink({ id, label, inline = false }: LegalLinkProps) {
  const openInApp = openLegalPage;
  const url = `${storeAppConnection?.origin ?? ""}${legalPageUrl(id)}`;

  return (
    <Anchor
      // Inside a sentence it takes that sentence's size, and no room of its own.
      {...(inline ? { fontSize: "unset", lineHeight: "unset" } : { ...bodyTextStyle, py: "3" })}
      {...(isWeb && NEW_TAB)}
      // With an `href` a store app's `Anchor` also opens the system browser.
      {...(openInApp === null
        ? { href: url }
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
