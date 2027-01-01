import { errorReportsSetting } from "./errorReportsSetting";

// Runs as this file loads. The entry files import it before the app, so that an error while the app
// itself loads is reported too.
errorReportsSetting.start();
