import { Fragment, type ReactNode } from "react";
import { Anchor } from "tamagui";

import { CONTACT_EMAIL } from "../../client/logic/support";
import { LegalLink } from "./LegalLink";

/**
 * A sentence, with each phrase in it that names somewhere to go made a link: "the rules" and
 * "terms of service" to the terms of service, and the contact address to a new message.
 */
export function TextWithLinks({ children }: { children: string }) {
  let start = 0;

  return children.split(PHRASES).map((part) => {
    const at = start;
    start += part.length;

    return <Fragment key={at.toString()}>{LINKS.get(part) ?? part}</Fragment>;
  });
}

const LINKS = new Map<string, ReactNode>([
  ["the rules", <LegalLink key="rules" id="terms-of-service" label="the rules" inline />],
  [
    "terms of service",
    <LegalLink key="terms" id="terms-of-service" label="terms of service" inline />,
  ],
  [
    CONTACT_EMAIL,
    <Anchor
      key="mail"
      href={`mailto:${CONTACT_EMAIL}`}
      fontSize="unset"
      lineHeight="unset"
      color="primary"
      textDecorationLine="underline"
    >
      {CONTACT_EMAIL}
    </Anchor>,
  ],
]);

// Captured, so that `split` keeps each phrase as a part of its own.
const PHRASES = new RegExp(`(${[...LINKS.keys()].join("|").replaceAll(".", "\\.")})`, "u");
