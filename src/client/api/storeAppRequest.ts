import { DEVICE_TOKEN_HEADER } from "../../shared/deviceToken";
import type { StoreAppConnection } from "../services/deviceTokenSource";

/** The URL to fetch: a store app has no page to be relative to, so it gets the Worker's origin. */
export function apiUrl(path: string, connection: StoreAppConnection | null): string {
  return connection === null ? path : `${connection.origin}${path}`;
}

/** The page whose host the live socket's address is built from: the Worker's origin in a store app, else the browser's own. */
export function livePage(
  connection: StoreAppConnection | null,
  browserLocation: { protocol: string; host: string },
): { protocol: string; host: string } {
  return connection === null ? browserLocation : new URL(connection.origin);
}

/** The headers only a store app adds: its device token. The web sends none, its cookie does the work. */
export async function storeAppHeaders(
  connection: StoreAppConnection | null,
): Promise<Record<string, string>> {
  return connection === null ? {} : { [DEVICE_TOKEN_HEADER]: await connection.deviceToken() };
}
