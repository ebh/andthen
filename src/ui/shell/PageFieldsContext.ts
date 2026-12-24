import { createContext } from "react";

import type { PageFields } from "../../client/services/fieldInView";

const doNothing = (): void => undefined;

/** Lets a field have the page around it keep it in view. Outside such a page it does nothing. */
export const PageFieldsContext = createContext<PageFields>({
  focused: doNothing,
  blurred: doNothing,
  changed: doNothing,
});
