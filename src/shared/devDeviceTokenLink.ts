import { deviceTokenSchema } from "./deviceToken.ts";

/**
 * The query parameter of a development link that makes the app use a given device token. Only a
 * development build reads it, and a release export must not contain it (`pnpm check:release-export`).
 */
export const DEV_DEVICE_TOKEN_PARAM = "devDeviceToken";

/** The device token a development link carries, or null when the URL has none or it is malformed. */
export function devDeviceTokenFromUrl(url: string | null): string | null {
  if (url === null || !URL.canParse(url)) {
    return null;
  }
  const value = new URL(url).searchParams.get(DEV_DEVICE_TOKEN_PARAM);
  const parsed = deviceTokenSchema.safeParse(value);

  return parsed.success ? parsed.data : null;
}

/** A story's address on a running `pnpm dev`, opened as the writer that holds `deviceToken`. */
export function devWebLink(origin: string, storyId: string, deviceToken: string): string {
  return `${origin}/${storyId}?${DEV_DEVICE_TOKEN_PARAM}=${deviceToken}`;
}

/** A story's app link, opened as the writer that holds `deviceToken`. */
export function devAppLink(storyId: string, deviceToken: string): string {
  return `andthen://${storyId}?${DEV_DEVICE_TOKEN_PARAM}=${deviceToken}`;
}
