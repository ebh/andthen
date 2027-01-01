import "posthog-js/dist/exception-autocapture";
import { ErrorTrackingExtensions } from "posthog-js/dist/extension-bundles";
import { posthog, type PostHog } from "posthog-js/dist/module.slim.no-external";

import { ERROR_REPORT_HOST } from "../../shared/errorReport";
import { outgoingErrorReport, type RunningErrorReports } from "../services/errorReporting";

/**
 * Reports errors nobody handled on the web. It keeps nothing in the browser, so a report can't be
 * tied to an earlier visit, and it loads no script and no settings from PostHog.
 */
export function startPlatformErrorReporting(projectToken: string): RunningErrorReports {
  let clientCount = 1;
  let client = startClient(projectToken, clientCount);

  return {
    // `opt_out_capturing()` keeps its answer in the browser and still sends a report that waits for
    // another try. A client that is not loaded drops both kinds.
    stop() {
      client.set_config({ capture_exceptions: false });
      // oxlint-disable-next-line no-underscore-dangle -- the library's own name
      client.__loaded = false;
    },
    // A new client, because the old one still holds the reports that waited when it stopped.
    resume() {
      clientCount += 1;
      try {
        client = startClient(projectToken, clientCount);
      } catch (failure) {
        console.error("Error reports not started again", failure);
      }
    },
  };
}

function startClient(projectToken: string, clientNumber: number): PostHog {
  return posthog.init(
    projectToken,
    {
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
    },
    `error-reports-${String(clientNumber)}`,
  );
}
