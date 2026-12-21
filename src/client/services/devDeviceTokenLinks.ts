import { devDeviceTokenFromUrl } from "../../shared/devDeviceTokenLink";
import { createStore, type Store } from "./store";

export interface DevLinksState {
  /** Whether the link that opened the app has been read, so the screens may show. */
  ready: boolean;
  /** Raised by each link that swaps the token while the app runs, to remount the screens. */
  generation: number;
}

export interface DevLinksEnvironment {
  /** The link that opened the app, if one did. */
  openingUrl: () => Promise<string | null | undefined>;
  /** Calls the listener with each link opened while the app runs. */
  onUrl: (listener: (url: string) => void) => () => void;
  replaceDeviceToken: (token: string) => Promise<void>;
}

/**
 * Development only: applies the device token that a development link carries. A link that cannot
 * be read or applied is logged and skipped, so the app still opens as whoever it was before,
 * rather than staying blank.
 */
export function createDevDeviceTokenLinks(environment: DevLinksEnvironment): Store<DevLinksState> {
  const links = createStore<DevLinksState>({ ready: false, generation: 0 }, () => {
    void applyOpeningLink();

    return environment.onUrl((url) => void applyLaterLink(url));
  });

  async function applyOpeningLink(): Promise<void> {
    await apply(environment.openingUrl);
    links.update((state) => ({ ...state, ready: true }));
  }

  async function applyLaterLink(url: string): Promise<void> {
    if (await apply(() => Promise.resolve(url))) {
      links.update((state) => ({ ...state, generation: state.generation + 1 }));
    }
  }

  async function apply(readUrl: DevLinksEnvironment["openingUrl"]): Promise<boolean> {
    try {
      const token = devDeviceTokenFromUrl((await readUrl()) ?? null);
      if (token === null) {
        return false;
      }
      await environment.replaceDeviceToken(token);

      return true;
    } catch (error) {
      console.warn("The development device-token link was not applied:", error);

      return false;
    }
  }

  return links;
}
