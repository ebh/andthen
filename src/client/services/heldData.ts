import { createLatestRequest } from "../logic/latestRequest";
import { onDeviceUserAdded } from "./account";
import { onDataDeleted } from "./dataDeleted";
import { createKeptValue } from "./keptValue";
import { onSessionChange } from "./sessionToken";
import { createStore, type Store } from "./store";
import { onStoryStarted } from "./storyStart";
import { fetchMeForSetting } from "./suggestionsSetting";
import { onUserChanged } from "./userChanged";

const kept = createKeptValue<boolean>();

/**
 * Whether the server holds anything of this user's to delete, asked while the page that offers it
 * shows, and again each time `onReturn` says the reader is back or something may have made or ended
 * a user. False until it has answered, and an answer that doesn't arrive changes nothing.
 */
export function createHeldData(onReturn: (listener: () => void) => () => void): Store<boolean> {
  const latest = createLatestRequest();
  const held = createStore(kept.get() ?? false, () => {
    ask();
    const stops = [
      onReturn(ask),
      onStoryStarted(ask),
      onDeviceUserAdded(ask),
      onUserChanged(ask),
      onSessionChange(() => {
        // The answer was about whoever was here before.
        held.update(() => false);
        ask();
      }),
      onDataDeleted(() => {
        held.update(() => false);
        ask();
      }),
    ];

    return () => {
      latest.cancel();
      for (const stop of stops) {
        stop();
      }
    };
  });

  function ask(): void {
    const isLatest = latest.start();
    void (async () => {
      const result = await fetchMeForSetting();
      if (isLatest() && result.ok) {
        const holds = result.value.holdsData === true;
        kept.keep(holds);
        held.update(() => holds);
      }
    })();
  }

  return { subscribe: held.subscribe, getSnapshot: held.getSnapshot };
}
