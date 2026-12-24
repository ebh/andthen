import type { DeviceStorage } from "../services/drafts";

/** Lasts while the tab is open, so it outlives a sign-in that leaves the page, such as Google's. */
export const tabStorage: DeviceStorage = {
  read(key) {
    try {
      return window.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  write(key, value) {
    // A browser can refuse storage, such as when its site data is blocked.
    try {
      window.sessionStorage.setItem(key, value);
    } catch {
      return;
    }
  },
};
