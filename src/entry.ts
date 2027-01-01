// The web entry. The store apps start from entry.native.ts.
import "./client/services/errorReportingAtStart";
import "expo-router/entry";
import { startAppInstall } from "./client/services/appInstall";

// Runs as the bundle loads: the browser can fire `beforeinstallprompt` before a component mounts.
startAppInstall();
