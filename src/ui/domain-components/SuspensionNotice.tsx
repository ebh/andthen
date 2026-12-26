import type { Ref } from "react";
import { Paragraph, type TamaguiElement } from "tamagui";

import { SUSPENDED_MESSAGE } from "../../client/logic/support";
import { TextWithLinks } from "../shell/TextWithLinks";
import { bodyTextStyle } from "../shell/textStyles";

interface SuspensionNoticeProps {
  /** Reads it out as it appears. */
  said?: boolean;
  /** Given where it may have to take focus. */
  focusRef?: Ref<TamaguiElement> | undefined;
}

/** Why a suspended person can't do what they came to do. */
export function SuspensionNotice({ said = false, focusRef }: SuspensionNoticeProps) {
  return (
    <Paragraph
      {...(said && { role: "alert" })}
      {...(focusRef !== undefined && { ref: focusRef, tabIndex: -1, outlineStyle: "none" })}
      {...bodyTextStyle}
    >
      <TextWithLinks>{SUSPENDED_MESSAGE}</TextWithLinks>
    </Paragraph>
  );
}
