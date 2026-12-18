import { getRandomBytes } from "expo-crypto";
import { getItemAsync, setItemAsync } from "expo-secure-store";

import { parseApiOrigin } from "./api/apiOrigin";
import { createDeviceTokenSource } from "./deviceTokenSource";
import type { StoreAppConnection } from "./deviceTokenSource";

const DEVICE_TOKEN_KEY = "andthen.deviceToken";

export const storeAppConnection: StoreAppConnection | null = {
  origin: parseApiOrigin(process.env.EXPO_PUBLIC_API_ORIGIN, process.env.NODE_ENV !== "production"),
  deviceToken: createDeviceTokenSource(
    {
      get: () => getItemAsync(DEVICE_TOKEN_KEY),
      set: (token) => setItemAsync(DEVICE_TOKEN_KEY, token),
    },
    getRandomBytes,
  ),
};
