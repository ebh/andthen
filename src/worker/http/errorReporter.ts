import { PostHog } from "posthog-node/edge";
import { z } from "zod";

import { cleanErrorProperties, ERROR_REPORT_HOST } from "../../shared/errorReport";

/** Reports an error nobody handled. Never throws, so a failed report can't change the answer. */
export type ErrorReporter = (error: unknown) => Promise<void>;

/** The part of `fetch` that the PostHog client uses. */
type SendReport = NonNullable<NonNullable<ConstructorParameters<typeof PostHog>[1]>["fetch"]>;

const reporterConfigSchema = z.object({
  POSTHOG_PROJECT_TOKEN: z.string().min(1),
  CF_VERSION_METADATA: z.object({ id: z.string() }).optional(),
});

/** A report holds up a retry of a story's turn timeout, so it gives up soon and never retries. */
const REPORT_TIMEOUT_MS = 3000;

/** The reporter for this `env`, or null where no project token is set, so only production reports. */
export function selectErrorReporter(env: object): ErrorReporter | null {
  const config = reporterConfigSchema.safeParse(env);

  return config.success
    ? errorReporter(
        config.data.POSTHOG_PROJECT_TOKEN,
        config.data.CF_VERSION_METADATA?.id,
        (url, init) => fetch(url, init),
      )
    : null;
}

export function errorReporter(
  projectToken: string,
  workerVersion: string | undefined,
  send: SendReport,
): ErrorReporter {
  return async (error) => {
    try {
      // A client per report: a Worker must not share one request's I/O with another.
      const client = new PostHog(projectToken, {
        host: ERROR_REPORT_HOST,
        fetch: send,
        requestTimeout: REPORT_TIMEOUT_MS,
        fetchRetryCount: 0,
        beforeSend: (event) => ({
          ...event,
          properties: cleanErrorProperties(event.properties ?? {}),
        }),
      });
      await client.captureExceptionImmediate(readableError(error), {
        // Names the sender, not a person: no report says whose request failed.
        distinctId: "worker",
        properties: {
          source: "worker",
          ...(workerVersion !== undefined && { $app_version: workerVersion }),
          $process_person_profile: false,
        },
      });
    } catch (failure) {
      console.error("Error report not sent", failure);
    }
  };
}

/**
 * A Zod error says what failed in JSON, which the clean-up would empty, because it is all in
 * quotes. This names each field and what was wrong with it, and no value.
 */
function readableError(error: unknown): unknown {
  if (!(error instanceof z.ZodError)) {
    return error;
  }

  const readable = new Error(
    error.issues.map(({ code, path }) => `${code} at ${path.join(".")}`).join(", "),
  );
  readable.name = "ZodError";
  if (error.stack !== undefined) {
    readable.stack = error.stack;
  }

  return readable;
}
