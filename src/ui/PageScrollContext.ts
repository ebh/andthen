import type { RefObject } from "react";
import { createContext } from "react";

/** The `ScrollView` of the page that provides it (`PageScroll`). Holds `null` until it mounts. */
export const PageScrollContext = createContext<RefObject<unknown>>({ current: null });
