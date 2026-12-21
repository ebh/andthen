import { webSha256 } from "../../shared/pushSubscriptionId";

/** SHA-256 for the client. The store apps get `platformSha256.native.ts`, because Hermes has no Web Crypto. */
export const platformSha256 = webSha256;
