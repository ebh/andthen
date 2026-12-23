import { createStore, type Store } from "../services/store";

/** A store app's field says where its caret is through `onSelectionChange`. */
export const focusedCaret: Store<number | null> = createStore<number | null>(null);
