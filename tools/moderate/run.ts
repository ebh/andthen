import {
  removePassageResponseSchema,
  reportsResponseSchema,
  type OpenReport,
  type ReportsResponse,
} from "../../src/shared/moderationApi.ts";
import { isRecordId } from "../../src/worker/ids.ts";
import { parseInvocation, type Command, type Environment } from "./commands.ts";
import { originFor, type OriginSources } from "./origin.ts";
import { formatReport } from "./print.ts";

export interface ModerateIo extends OriginSources {
  send: (url: string, init: RequestInit) => Promise<Response>;
  /** Asks the question and gives back what was typed. */
  ask: (question: string) => Promise<string>;
  log: (line: string) => void;
}

interface Target {
  environment: Environment;
  origin: string;
  secret: string;
}

// A suspension answers 409 while some of the user's stories are left, and each try leaves more.
const TRIES_WHILE_UNFINISHED = 10;

/** A failure the person can act on, as the message says. */
class ModerateError extends Error {}

/** Runs `pnpm moderate` with these arguments and gives back the exit code. */
export async function moderate(args: readonly string[], io: ModerateIo): Promise<number> {
  const secret = io.env["MODERATION_SECRET"];
  const invocation = parseInvocation(args, secret);
  if (invocation.type === "refused") {
    io.log(invocation.message);
    return 2;
  }

  const { environment, command } = invocation;
  const found = originFor(environment, io);
  if (found.type === "missing") {
    io.log(found.message);
    return 2;
  }
  if (secret === undefined || secret === "") {
    io.log(`Set MODERATION_SECRET to the ${environment} environment’s secret.`);
    return 2;
  }

  io.log(`Environment: ${environment} (${found.origin})`);
  try {
    return await perform(command, { environment, origin: found.origin, secret }, io);
  } catch (error) {
    if (!(error instanceof ModerateError)) {
      throw error;
    }
    io.log(error.message);
    return 1;
  }
}

async function perform(command: Command, target: Target, io: ModerateIo): Promise<number> {
  if (command.name === "reports") {
    const reports = await openReports(target, io, null);
    io.log(
      reports.length === 0
        ? `No open reports in ${target.environment}.`
        : reports.map((report) => formatReport(report)).join("\n\n"),
    );

    return 0;
  }

  if (target.environment === "production") {
    const answer = await io.ask(`Type yes to ${command.name} ${command.id} in production: `);
    if (answer.trim() !== "yes") {
      io.log("Nothing was changed.");
      return 1;
    }
  }
  const response = await request(command.path, { method: "POST", body: "{}" }, target, io);
  io.log(`Done: ${command.name} ${command.id}.`);
  if (command.name === "remove") {
    await offerSuspension(response, target, io);
  }

  return 0;
}

// The author's ID in a report email is gone once they have signed in, so this one is current.
async function offerSuspension(
  response: Response,
  { environment }: Target,
  io: ModerateIo,
): Promise<void> {
  const removed = removePassageResponseSchema.safeParse(await response.json().catch(() => null));
  if (removed.success && isRecordId(removed.data.authorId)) {
    const { authorId } = removed.data;
    io.log(
      `Author ${authorId}. To stop them writing:\n  pnpm moderate --env ${environment} suspend ${authorId}`,
    );
  }
}

async function openReports(
  target: Target,
  io: ModerateIo,
  cursor: string | null,
): Promise<OpenReport[]> {
  const query = cursor === null ? "" : `?cursor=${encodeURIComponent(cursor)}`;
  const response = await request(`/api/reports${query}`, { method: "GET" }, target, io);
  const page = await readPage(response, target);

  return page.nextCursor === null
    ? page.reports
    : [...page.reports, ...(await openReports(target, io, page.nextCursor))];
}

async function readPage(response: Response, target: Target): Promise<ReportsResponse> {
  try {
    return reportsResponseSchema.parse(await response.json());
  } catch {
    throw new ModerateError(`${target.origin} didn’t answer with a list of reports.`);
  }
}

// A redirect is refused, so that the secret only ever goes to the origin named above.
async function request(
  path: string,
  init: { method: string; body?: string },
  target: Target,
  io: ModerateIo,
  triesLeft = TRIES_WHILE_UNFINISHED,
): Promise<Response> {
  let response: Response;
  try {
    response = await io.send(`${target.origin}${path}`, {
      ...init,
      redirect: "error",
      headers: {
        Authorization: `Bearer ${target.secret}`,
        ...(init.body !== undefined && { "Content-Type": "application/json" }),
      },
    });
  } catch {
    const hint = target.environment === "local" ? " Is `pnpm dev` running?" : "";
    throw new ModerateError(`Couldn’t reach ${target.origin}.${hint}`);
  }
  if (response.status === 409 && !path.endsWith("/restore") && triesLeft > 1) {
    return request(path, init, target, io, triesLeft - 1);
  }
  if (!response.ok) {
    throw new ModerateError(refusal(response.status, path, target.environment));
  }

  return response;
}

function refusal(status: number, path: string, environment: Environment): string {
  if (status === 401) {
    return `${environment} refused the secret. Check that MODERATION_SECRET is the one set for ${environment}, and at least 32 characters.`;
  }
  if (status === 404 && path.endsWith("/suspend")) {
    return `Nobody in ${environment} has that ID. A sign-in changes it: run \`pnpm moderate --env ${environment} remove <passage>\` again to see the current ID. It is safe to repeat.`;
  }
  if (status === 404) {
    return `Nothing in ${environment} has that ID. \`pnpm moderate --env ${environment} reports\` lists the open reports.`;
  }
  if (status === 409 && path.endsWith("/restore")) {
    return "Its author deleted their data, so there is no text to bring back.";
  }
  if (status === 409) {
    return "Not finished: some stories are left. Run the same command again.";
  }

  return `${environment} answered ${String(status)}.`;
}
