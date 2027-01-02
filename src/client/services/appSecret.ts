import { handoverPassSchema, newPass } from "../../shared/handover";
import { sha256Hex, type Sha256 } from "../../shared/pushSubscriptionId";

/** Where the phone keeps the secret: secure storage. */
export interface AppSecretStorage {
  get: () => Promise<string | null>;
  set: (secret: string) => Promise<void>;
  remove: () => Promise<void>;
}

/**
 * The secret that proves a pass came back to the app that asked for it. It is kept on the phone,
 * because iOS can end the app while the person is in their browser.
 */
export interface AppSecret {
  /** Makes a new secret in place of the last. Returns its hash, for the address the browser opens. */
  renew: () => Promise<string>;
  read: () => Promise<string | null>;
  forget: () => Promise<void>;
}

export function createAppSecret(
  storage: AppSecretStorage,
  randomBytes: (count: number) => Uint8Array,
  sha256: Sha256,
): AppSecret {
  return {
    async renew() {
      const secret = newPass(randomBytes);
      await storage.set(secret);

      return sha256Hex(secret, sha256);
    },
    async read() {
      const stored = handoverPassSchema.safeParse(await storage.get());

      return stored.success ? stored.data : null;
    },
    forget: storage.remove,
  };
}
