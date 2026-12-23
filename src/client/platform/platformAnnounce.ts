import { createStore, type Store } from "../services/store";

const announced = createStore("");

export const announcement: Store<string> = announced;

export function announce(text: string): void {
  // A line that does not change is not read again, so a repeat ends in an extra space.
  announced.update((previous) => (previous === text ? `${text}\u00A0` : text));
}
