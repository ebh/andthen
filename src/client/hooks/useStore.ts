import { useSyncExternalStore } from "react";

import type { Store } from "../services/store";

export function useStore<Value>(store: Store<Value>): Value {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
