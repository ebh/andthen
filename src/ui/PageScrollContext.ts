import type { RefObject } from "react";
import { createContext } from "react";

/** The root layout's ScrollView, which every page scrolls in. Holds `null` until it mounts. */
export const PageScrollContext = createContext<RefObject<unknown>>({ current: null });
