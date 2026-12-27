import { appearanceFrom, type Appearance } from "../logic/appearance";
import { deviceStorage } from "../platform/platformDeviceStorage";
import { showAppearance } from "../platform/platformAppearance";
import type { DeviceStorage } from "./drafts";
import { createStore, type Store } from "./store";

interface AppearanceSettingEnvironment {
  storage: DeviceStorage;
  /** Gives the appearance to what the app's own theme doesn't draw. */
  show: (appearance: Appearance) => void;
}

export interface AppearanceSetting extends Store<Appearance> {
  /** Shows the stored appearance, and follows a choice made in another tab for as long as the app runs. */
  start: () => void;
  choose: (appearance: Appearance) => void;
}

const KEY = "appearance";

/** Whether the app is light, dark or as the system is. It belongs to the device, not to a user. */
export function createAppearanceSetting({
  storage,
  show,
}: AppearanceSettingEnvironment): AppearanceSetting {
  const stored = (): Appearance => appearanceFrom(storage.read(KEY));
  const chosen = createStore(stored());

  function set(appearance: Appearance): void {
    chosen.update(() => appearance);
    show(appearance);
  }

  return {
    subscribe: chosen.subscribe,
    getSnapshot: chosen.getSnapshot,
    start() {
      show(chosen.getSnapshot());
      storage.onChangedElsewhere?.(KEY, () => {
        set(stored());
      });
    },
    choose(appearance) {
      storage.write(KEY, appearance);
      set(appearance);
    },
  };
}

export const appearanceSetting = createAppearanceSetting({
  storage: deviceStorage,
  show: showAppearance,
});
