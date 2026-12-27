// The web entry. The store apps start from entry.native.ts.
import "expo-router/entry";
import { appearanceSetting } from "./client/services/appearanceSetting";
import { startAppInstall } from "./client/services/appInstall";

// Runs as the bundle loads: the browser can fire `beforeinstallprompt` before a component mounts.
startAppInstall();
appearanceSetting.start();
