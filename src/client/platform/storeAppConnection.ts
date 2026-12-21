import type { StoreAppConnection } from "../services/deviceTokenSource";

/** The web has no store-app connection: it reaches the Worker on its own origin, with its cookie. */
export const storeAppConnection: StoreAppConnection | null = null;
