import { getRandomBytes } from "expo-crypto";
import { getItemAsync, setItemAsync } from "expo-secure-store";

import { parseApiOrigin } from "../api/apiOrigin";
import { createDeviceTokenSource } from "../services/deviceTokenSource";
import type { StoreAppConnection } from "../services/deviceTokenSource";

const DEVICE_TOKEN_KEY = "andthen.deviceToken";

const deviceToken = createDeviceTokenSource(
  {
    get: () => getItemAsync(DEVICE_TOKEN_KEY),
    set: (token) => setItemAsync(DEVICE_TOKEN_KEY, token),
  },
  getRandomBytes,
);

export const storeAppConnection: StoreAppConnection | null = {
  origin: parseApiOrigin(process.env.EXPO_PUBLIC_API_ORIGIN, process.env.NODE_ENV !== "production"),
  deviceToken,
};

/** Makes the app use `token` from the next request on. Only a development link calls it. */
export const replaceDeviceToken: (token: string) => Promise<void> = deviceToken.replace;
