import { isRecordId } from "../../src/worker/ids.ts";

export const ENVIRONMENTS = ["local", "preview", "production"] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

/** Each command that changes something, with the route it posts to. */
const CHANGES = {
  suspend: (id: string) => `/api/users/${id}/suspend`,
  unsuspend: (id: string) => `/api/users/${id}/unsuspend`,
  remove: (id: string) => `/api/passages/${id}/remove`,
  restore: (id: string) => `/api/passages/${id}/restore`,
  close: (id: string) => `/api/reports/${id}/close`,
};
export type Change = keyof typeof CHANGES;

export type Command = { name: "reports" } | { name: Change; id: string; path: string };

export type Invocation =
  | { type: "run"; environment: Environment; command: Command }
  | { type: "refused"; message: string };

export const USAGE = `Usage: pnpm moderate --env <${ENVIRONMENTS.join("|")}> <command> [id]

  reports             list the open reports, oldest first
  close <report>      close a report
  remove <passage>    stop sending a passage’s text to readers and close its reports
  restore <passage>   show a removed passage again
  suspend <user>      stop a user writing and take them out of every story
  unsuspend <user>    let a suspended user write again

The secret is read from MODERATION_SECRET in the environment, never from an argument.`;

function isEnvironment(value: string | undefined): value is Environment {
  return ENVIRONMENTS.some((environment) => environment === value);
}

function isChange(value: string): value is Change {
  return Object.hasOwn(CHANGES, value);
}

function refused(message: string): Invocation {
  return { type: "refused", message };
}

/**
 * What the arguments ask for. No environment is assumed, and an argument that is the secret, or
 * passes itself off as a way to give it, is refused without being echoed.
 */
export function parseInvocation(args: readonly string[], secret: string | undefined): Invocation {
  const givesSecret = args.some(
    (arg) => /secret/iu.test(arg) || (secret !== undefined && secret !== "" && arg === secret),
  );
  if (givesSecret) {
    return refused(
      "Don’t pass the secret as an argument: it stays in your shell history. Set MODERATION_SECRET in the environment.",
    );
  }

  const [flag, environment, name, id, ...rest] = args;
  if (flag !== "--env" || !isEnvironment(environment) || name === undefined || rest.length > 0) {
    return refused(USAGE);
  }
  if (name === "reports") {
    return id === undefined ? { type: "run", environment, command: { name } } : refused(USAGE);
  }
  if (!isChange(name) || id === undefined) {
    return refused(USAGE);
  }
  if (!isRecordId(id)) {
    return refused(
      "That doesn’t look like an ID. Copy it from the report email or from `reports`.",
    );
  }

  return { type: "run", environment, command: { name, id, path: CHANGES[name](id) } };
}
