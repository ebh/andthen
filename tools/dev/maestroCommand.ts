import { API_LEVEL } from "../../src/shared/apiLevel.ts";

/** The origin of the Worker the app under test talks to, as `URL.origin` writes it. */
export function apiOrigin(raw: string | undefined): string {
  if (raw === undefined || raw === "") {
    throw new Error("Set API_ORIGIN to the Worker the installed app talks to, with no path.");
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`API_ORIGIN is not a URL: ${raw}`);
  }
  // A release build refuses an http origin. A development build on the simulator talks to
  // `pnpm dev` over http, so loopback hosts are allowed; the flows match either scheme.
  const isLoopback = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback)) {
    throw new Error(`API_ORIGIN must be an https origin (or http on localhost), got ${raw}`);
  }

  return url.origin;
}

/**
 * The arguments for the Maestro binary. A `test` run gets the output folder and the values the
 * flows read (`API_ORIGIN`, `API_LEVEL`) right after `test`; whatever stands before `test` is
 * Maestro's global options (such as `--udid`) and stays where it is. Any other Maestro command
 * passes through as typed. `origin` is read only when a `test` run needs it.
 */
export function maestroArguments(
  args: string[],
  outputDir: string,
  flowsDir: string,
  origin: () => string,
): string[] {
  const given = args.length === 0 ? ["test", flowsDir] : args;
  const testAt = given.indexOf("test");
  if (testAt === -1) {
    return args;
  }

  const after = given.slice(testAt + 1);
  const hasOutputDir = after.some(
    (argument) => argument === "--test-output-dir" || argument.startsWith("--test-output-dir="),
  );

  return [
    ...given.slice(0, testAt),
    "test",
    ...(hasOutputDir ? [] : ["--test-output-dir", outputDir]),
    "-e",
    `API_ORIGIN=${origin()}`,
    "-e",
    `API_LEVEL=${API_LEVEL.toString()}`,
    ...after,
  ];
}
