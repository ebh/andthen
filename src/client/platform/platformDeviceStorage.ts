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
    // A page the browser holds back while another is open hears of nothing, so it compares when it is
    // shown again. What a browser refused to store is no change, and must stay on the page.
    let storedWhenHidden: string | null = null;
    const hidden = (): void => {
      storedWhenHidden = deviceStorage.read(key);
    };
    const shownAgain = (event: PageTransitionEvent): void => {
      if (event.persisted && deviceStorage.read(key) !== storedWhenHidden) {
        listener();
      }
    };
    window.addEventListener("storage", heard);
    window.addEventListener("pagehide", hidden);
    window.addEventListener("pageshow", shownAgain);

    return () => {
      window.removeEventListener("storage", heard);
      window.removeEventListener("pagehide", hidden);
      window.removeEventListener("pageshow", shownAgain);
    };
  },
};
