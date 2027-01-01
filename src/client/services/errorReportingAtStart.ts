import { startPlatformErrorReporting } from "../platform/platformErrorReporting";
import { startErrorReporting } from "./errorReporting";

// Runs as this file loads. The entry files import it before the app, so that an error while the app
// itself loads is reported too.
startErrorReporting(process.env.EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN, startPlatformErrorReporting);
