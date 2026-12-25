/**
 * While `open`, the system's own way back closes what is open and stays on the page. A browser's
 * back button can't be held, so this is the store apps' (`platformSystemBack.native.ts`).
 */
export function useSystemBackCloses(_open: boolean, _close: () => void): void {}
