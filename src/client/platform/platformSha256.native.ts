import { CryptoDigestAlgorithm, digest } from "expo-crypto";

import type { Sha256 } from "../../shared/pushSubscriptionId";

export const platformSha256: Sha256 = (data) =>
  digest(CryptoDigestAlgorithm.SHA256, new Uint8Array(data));
