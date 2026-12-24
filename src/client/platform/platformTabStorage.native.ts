import type { DeviceStorage } from "../services/drafts";

const kept = new Map<string, string>();

/** Lasts while the app runs: a sign-in in a store app never closes it. */
export const tabStorage: DeviceStorage = {
  read: (key) => kept.get(key) ?? null,
  write(key, value) {
    kept.set(key, value);
  },
};
