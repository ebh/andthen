import type { DeviceStorage } from "../services/drafts";

// A browser can refuse storage, such as when its site data is blocked or full. The text then lasts
// only as long as the page.
export const deviceStorage: DeviceStorage = {
  read(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  write(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      return;
    }
  },
  onChangedElsewhere(key, listener) {
    const heard = (event: StorageEvent): void => {
      // A browser that clears its whole storage names no key.
      if (event.key === key || event.key === null) {
        listener();
      }
    };
    window.addEventListener("storage", heard);

    return () => {
      window.removeEventListener("storage", heard);
    };
  },
};
