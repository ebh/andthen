import { z } from "zod";

/** PostHog's EU address. Error reports from the Worker and from every app go here. */
export const ERROR_REPORT_HOST = "https://eu.i.posthog.com";

/**
 * The only fields an error report may carry. Everything else a PostHog library adds is dropped, such
 * as the page's address, which holds the story's ID and so lets anyone read its opening and join.
 */
const KEPT_PROPERTIES: ReadonlySet<string> = new Set([
  "$app_build",
  "$app_namespace",
  "$app_version",
  "$browser",
  "$browser_version",
  "$device_model",
  "$device_type",
  "$exception_level",
  "$expo_channel",
  "$expo_is_embedded_launch",
  "$expo_runtime_version",
  "$expo_update_id",
  "$geoip_disable",
  "$lib",
  "$lib_version",
  "$os",
  "$os_name",
  "$os_version",
  "$process_person_profile",
  "$release_id",
  "$session_id",
  // PostHog's browser library names the project and the sender here.
  "distinct_id",
  "token",
  // Ours: which of the three places the error came from.
  "source",
]);

const KEPT_FRAME_FIELDS: ReadonlySet<string> = new Set([
  "chunk_id",
  "colno",
  "filename",
  "function",
  "in_app",
  "lineno",
  "platform",
]);

/** How the error was caught, and how it links to the error that caused it. */
const KEPT_MECHANISM_FIELDS: ReadonlySet<string> = new Set([
  "exception_id",
  "handled",
  "parent_id",
  "synthetic",
  "type",
]);

const MAX_MESSAGE_LENGTH = 300;

const MAX_CHECKED_LENGTH = 2000;

const jsonSchema = z.json();

/** Plain JSON, which is all that PostHog's libraries send. */
type Json = z.infer<typeof jsonSchema>;

const exceptionListSchema = z.array(
  z.object({
    type: z.string().optional(),
    value: z.string().optional(),
    mechanism: z.record(z.string(), z.unknown()).optional(),
    stacktrace: z
      .object({ type: z.string(), frames: z.array(z.record(z.string(), z.unknown())) })
      .optional(),
  }),
);

/**
 * The properties of an error report with nothing in them that a person wrote, and no story's ID.
 * An exception list that is not in PostHog's documented shape is left out whole.
 */
export function cleanErrorProperties(properties: object): Record<string, Json> {
  const exceptions = exceptionListSchema.safeParse(
    "$exception_list" in properties ? properties.$exception_list : undefined,
  );

  return {
    ...keepFields(properties, KEPT_PROPERTIES),
    ...(exceptions.success && { $exception_list: exceptions.data.map(cleanException) }),
  };
}

function keepFields(from: object, names: ReadonlySet<string>): Record<string, Json> {
  const kept: Record<string, Json> = {};
  for (const [name, value] of Object.entries(from)) {
    const json = jsonSchema.safeParse(value);
    if (names.has(name) && json.success) {
      kept[name] = json.data;
    }
  }

  return kept;
}

function cleanException(exception: z.infer<typeof exceptionListSchema>[number]): Json {
  const { type, value, mechanism, stacktrace } = exception;

  return {
    ...(type !== undefined && { type: cleanErrorMessage(type) }),
    ...(value !== undefined && { value: cleanErrorMessage(value) }),
    ...(mechanism !== undefined && { mechanism: keepFields(mechanism, KEPT_MECHANISM_FIELDS) }),
    ...(stacktrace && {
      stacktrace: { type: stacktrace.type, frames: stacktrace.frames.map(cleanFrame) },
    }),
  };
}

// A frame can also hold the lines of code around it and the values of variables.
function cleanFrame(frame: Record<string, unknown>): Json {
  const { filename } = frame;

  return {
    ...keepFields(frame, KEPT_FRAME_FIELDS),
    ...(typeof filename === "string" && { filename: cleanFilename(filename) }),
  };
}

// An error in the page itself is given the page's address, which names the story.
function cleanFilename(filename: string): string {
  return /\.(js|ts|tsx|mjs|jsbundle|bundle)(\?|$)/.test(filename)
    ? filename.replace(/\?.*$/, "")
    : "[page]";
}

/**
 * An error's message without what it quotes. An engine quotes the text it failed on, which can be
 * what someone wrote: `"Once upon"... is not valid JSON`. A name in single quotes stays when it
 * reads as code, because it is the useful part of `reading 'length'`.
 */
export function cleanErrorMessage(message: string): string {
  return (
    message
      // Keeps the patterns below fast on a very long message.
      .slice(0, MAX_CHECKED_LENGTH)
      .replace(/"[^]*"|"[^]*$/g, '"…"')
      .replace(/“[^]*”|“[^]*$/g, "“…”")
      .replace(/`[^]*`|`[^]*$/g, "`…`")
      .replace(/(?<![\w$.])'(?![\w$.]+'(?!\w))(?:[^]*'(?!\w)|[^]*$)/g, "'…'")
      .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[address]")
      .replace(/[^\s@]+@[^\s@]+/g, "[email]")
      .replace(/\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b|\b[\da-f]{32}\b/gi, "[id]")
      .replace(/\buser_(?!id\b)\w+/g, "[id]")
      .replace(/Expo(?:nent)?PushToken\[[^\]]*\]?|[\w-]{32,}/g, "[token]")
      .replace(/\/[a-z0-9]{5}(?![\w-]|\.\w)/gi, "/[story]")
      .replace(/\b(story|participant of story) [a-z0-9]{5}\b/gi, "$1 [story]")
      .slice(0, MAX_MESSAGE_LENGTH)
  );
}
