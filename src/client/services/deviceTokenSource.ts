import { deviceTokenSchema } from "../../shared/deviceToken";

/** Where the phone keeps its device token between launches: secure storage. */
export interface DeviceTokenStore {
  get: () => Promise<string | null>;
  set: (token: string) => Promise<void>;
  remove: () => Promise<void>;
}

/** The device token, with a way to swap it for a given one. */
export type DeviceTokenSource = (() => Promise<string>) & {
  /** Stores `token` and makes it the one `source()` returns from now on. Throws on a malformed token. */
  replace: (token: string) => Promise<void>;
  /** Drops the stored token, so that the next `source()` makes a new one. */
  forget: () => Promise<void>;
};

/** What a store app needs to reach the Worker: its origin and its device token. */
export interface StoreAppConnection {
  /** The Worker's origin, with no path. */
  origin: string;
  /** The device token, made and stored on first use. */
  deviceToken: () => Promise<string>;
}

/**
 * The device token, made on first use and kept in `store` from then on. Concurrent callers share
 * one lookup, so two requests on a first launch cannot each make a token. A stored value that is
 * not a valid token is replaced: the Worker would answer 400 to it for ever.
 */
export function createDeviceTokenSource(
  store: DeviceTokenStore,
  randomBytes: (count: number) => Uint8Array,
): DeviceTokenSource {
  let pending: Promise<string> | null = null;

  const source = () => {
    pending ??= loadOrMake(store, randomBytes).catch((error: unknown) => {
      pending = null;
      throw error;
    });

    return pending;
  };
  const replace = async (token: string): Promise<void> => {
    const valid = deviceTokenSchema.parse(token);
    await store.set(valid);
    pending = Promise.resolve(valid);
  };

  const forget = async (): Promise<void> => {
    await store.remove();
    pending = null;
  };

  return Object.assign(source, { replace, forget });
}

async function loadOrMake(
  store: DeviceTokenStore,
  randomBytes: (count: number) => Uint8Array,
): Promise<string> {
  const stored = deviceTokenSchema.safeParse(await store.get());
  if (stored.success) {
    return stored.data;
  }

  const token = Array.from(randomBytes(32), (byte) => byte.toString(16).padStart(2, "0")).join("");
  await store.set(token);

  return token;
}
