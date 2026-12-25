import { LegalLink } from "../shell/LegalLink";

/** A refusal's words, with "the rules" in them a link to the terms of service. */
export function RefusalText({ children }: { children: string }) {
  const [before, after] = children.split("the rules");

  return after === undefined ? (
    children
  ) : (
    <>
      {before}
      <LegalLink id="terms-of-service" label="the rules" inline />
      {after}
    </>
  );
}
