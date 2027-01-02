import "posthog-js/dist/exception-autocapture";
import { ErrorTrackingExtensions } from "posthog-js/dist/extension-bundles";
import { posthog } from "posthog-js/dist/module.slim.no-external";

import { ERROR_REPORT_HOST } from "../../shared/errorReport";
import { outgoingErrorReport } from "../services/errorReporting";

/**
 * Reports errors nobody handled on the web. It keeps nothing in the browser, so a report can't be
 * tied to an earlier visit, and it loads no script and no settings from PostHog.
 */
export function startPlatformErrorReporting(projectToken: string): void {
  posthog.init(projectToken, {
    api_host: ERROR_REPORT_HOST,
    extensionClasses: ErrorTrackingExtensions,
    persistence: "memory",
    advanced_disable_flags: true,
    disable_external_dependency_loading: true,
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    person_profiles: "never",
    capture_exceptions: {
      capture_unhandled_errors: true,
      capture_unhandled_rejections: true,
      capture_console_errors: false,
    },
    before_send: (event) => outgoingErrorReport(event, "web"),
  });
}
