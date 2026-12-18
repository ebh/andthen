import type { ConfigContext, ExpoConfig } from "expo/config";

import { parseApiOrigin } from "./src/client/api/apiOrigin.ts";

/**
 * Adds to `app.json` what depends on the build's environment: the domain whose https links open the
 * iOS app (universal links). It is the Worker's own host, so a preview build claims the preview
 * address and a production build claims the production one. A local build, whose Worker is on
 * `http:`, claims nothing, because Apple only fetches an https domain's association file.
 * `eas-cli` reads this config with `EXPO_NO_DOTENV=1`, so the origin can be unset here: that claims
 * nothing too, and the app itself refuses to start without an origin.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const { name, slug } = config;
  if (name === undefined || slug === undefined) {
    throw new Error("app.json must set name and slug");
  }
  const configuredOrigin = process.env.EXPO_PUBLIC_API_ORIGIN;
  if (configuredOrigin === undefined) {
    return { ...config, name, slug };
  }
  const { protocol, host } = new URL(parseApiOrigin(configuredOrigin, true));
  if (protocol !== "https:") {
    return { ...config, name, slug };
  }

  return {
    ...config,
    name,
    slug,
    ios: { ...config.ios, associatedDomains: [`applinks:${host}`] },
  };
};
