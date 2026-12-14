import { useAppUpdate } from "./platformAppUpdate";

/**
 * What the update screen needs. The browser always has its update to apply, because a refused
 * page is fixed by reloading it, so it never waits for one, never looks for one and has no store
 * page. The store apps get `platformUpdateRequired.native.ts`.
 */
export function useUpdateRequired(): {
  updateReady: boolean;
  applyUpdate: () => Promise<void>;
  checkForUpdate: () => Promise<void>;
  openStore: undefined;
} {
  const { applyUpdate } = useAppUpdate();

  return { updateReady: true, applyUpdate, checkForUpdate: skipCheck, openStore: undefined };
}

function skipCheck(): Promise<void> {
  return Promise.resolve();
}
