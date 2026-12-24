import { HeaderHeightContext } from "expo-router/react-navigation";
import { useContext } from "react";

import { PageScrollContext } from "./PageScrollContext";

interface Scrollable {
  scrollTo: (options: { y: number; animated: boolean }) => void;
}

/**
 * Takes the page that is around the caller back to its top, for a step that replaces what the page
 * shows. A store app's page runs under a see-through header, so its top is a header's height up.
 */
export function useScrollPageToTop(): () => void {
  const page = useContext(PageScrollContext);
  const headerHeight = useContext(HeaderHeightContext) ?? 0;

  return () => {
    if (isScrollable(page.current)) {
      page.current.scrollTo({ y: -headerHeight, animated: false });
    }
  };
}

function isScrollable(node: unknown): node is Scrollable {
  return (
    typeof node === "object" &&
    node !== null &&
    "scrollTo" in node &&
    typeof node.scrollTo === "function"
  );
}
