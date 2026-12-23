import type { ConfigContext, ExpoConfig } from "expo/config";

import { parseApiOrigin } from "./src/client/api/apiOrigin.ts";

/**
 * Adds to `app.json` what depends on the build's environment: the domain whose https links open the
 * iOS app (universal links). It is the Worker's own host, so a preview build claims the preview
 * address and a production build claims the production one. A local build, whose Worker is on
 * `http:`, claims nothing, because Apple only fetches an https domain's association file.
 * `eas-cli` reads this config with `EXPO_NO_DOTENV=1`, so the origin can be unset here: that claims
 * nothing too, and the app itself refuses to start without an origin.
 *
 * `pnpm build` sets `WEB_EXPORT`, which puts every page of the web app in its first download.
 */
export default ({ config: appJson }: ConfigContext): ExpoConfig => {
  const config = process.env.WEB_EXPORT === "1" ? withoutLazyPages(appJson) : appJson;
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

/**
 * Expo Router makes each web page a download of its own by default, and draws nothing at all until it
 * has arrived. The whole page then went blank for about 300 ms the first time a reader opened a story,
 * and the update notice jumped from the foot of the window to the top of it.
 *
 * Set here, not in `app.json`: an option there changes the native fingerprint, which would stop
 * over-the-air updates to every installed store app over a setting that only the web reads.
 */
function withoutLazyPages(config: ConfigContext["config"]): ConfigContext["config"] {
  return {
    ...config,
    plugins: (config.plugins ?? []).map((plugin) =>
      plugin === "expo-router" ? ["expo-router", { asyncRoutes: { web: false } }] : plugin,
    ),
  };
}
