import { createStore, type Store } from "../services/store";

/** Always 0 in a browser, where `SafeAreaFrame` ends the page above the keyboard. */
export const keyboardHeight: Store<number> = createStore(0);
