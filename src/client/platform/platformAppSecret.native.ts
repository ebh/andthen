import { getRandomBytes } from "expo-crypto";
import { deleteItemAsync, getItemAsync, setItemAsync } from "expo-secure-store";

import { createAppSecret, type AppSecret } from "../services/appSecret";
import { platformSha256 } from "./platformSha256";

const APP_SECRET_KEY = "andthen.appSecret";

export const appSecret: AppSecret | null = createAppSecret(
  {
    get: () => getItemAsync(APP_SECRET_KEY),
    set: (secret) => setItemAsync(APP_SECRET_KEY, secret),
    remove: () => deleteItemAsync(APP_SECRET_KEY),
  },
  getRandomBytes,
  platformSha256,
);
