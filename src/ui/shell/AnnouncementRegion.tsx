import { useState } from "react";
import { Paragraph, VisuallyHidden } from "tamagui";

import { useStore } from "../../client/hooks/useStore";
import { announcement } from "../../client/platform/platformAnnounce";

/** Shows only what is announced while it is on the page, never the last page's line. */
export function AnnouncementRegion() {
  const text = useStore(announcement);
  const [heardBefore] = useState(text);
  const [spoken, setSpoken] = useState(false);
  if (!spoken && text !== heardBefore) {
    setSpoken(true);
  }

  return (
    <VisuallyHidden>
      <Paragraph role="status">{spoken ? text : ""}</Paragraph>
    </VisuallyHidden>
  );
}
