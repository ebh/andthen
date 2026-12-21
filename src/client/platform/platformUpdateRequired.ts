import { applyAppUpdate } from "../services/appUpdate";

/**
 * What the update screen needs. The browser always has its update to apply, because a refused
 * page is fixed by reloading it, so it never waits for one, never looks for one and has no store
 * page. The store apps get `platformUpdateRequired.native.ts`.
 */
export function useUpdateRequired(): {
  updateReady: boolean;
  applyUpdate: () => Promise<void>;
  openStore: undefined;
} {
  return { updateReady: true, applyUpdate: applyAppUpdate, openStore: undefined };
}
