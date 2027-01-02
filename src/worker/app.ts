import { Hono } from "hono";

import type { HealthResponse } from "../shared/api";
import { MIN_API_LEVEL } from "../shared/apiLevel";
import { wordListFilter } from "./contentFilter/wordListFilter";
import {
  guardMutation,
  handleError,
  handleNotFound,
  limitBody,
  noStore,
  requireApiLevel,
} from "./http/http";
import { selectErrorReporter, type ErrorReporter } from "./http/errorReporter";
import { newStoryId } from "./ids";
import { selectPushSender } from "./push/push";
import { selectClerkUserDeleter } from "./http/clerkUsers";
import { selectSessionVerifier } from "./http/sessionToken";
import { blockRoutes } from "./routes/blocks";
import { storeAppPushTokenRoutes } from "./routes/storeAppPushTokens";
import { pushSubscriptionRoutes } from "./routes/pushSubscriptions";
import { lastReadPassageRoutes } from "./routes/lastReadPassage";
import { liveRoutes } from "./routes/live";
import { moderationRoutes } from "./routes/moderation";
import { participantRoutes } from "./routes/participants";
import { passageRoutes } from "./routes/passages";
import { reportRoutes, type ReportDeps } from "./routes/reports";
import { selectReportMailer } from "./moderation/reportMailer";
import { skipRoutes } from "./routes/skip";
import { storyRoutes, type StoryDeps } from "./routes/stories";
import { suggestionRoutes } from "./routes/suggestions";
import { userRoutes, type UserDeps } from "./routes/users";
import { selectSuggestionProvider } from "./suggestions/select";

export function createApp(
  deps: StoryDeps &
    ReportDeps &
    UserDeps & {
      /** The oldest client API level to serve; tests raise it to exercise `client_outdated`. */
      minApiLevel?: number | undefined;
      /** Reports an error nobody handled. Null reports nothing. */
      errorReporter: (env: Env) => ErrorReporter | null;
    },
): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>();

  app.onError((error, c) => handleError(error, c, deps.errorReporter(c.env)));
  app.notFound(handleNotFound);
  // The level check runs before the origin, content-type and body checks, so a stale client
  // always gets `client_outdated`, whatever else is wrong with its request.
  app.use(
    "/api/*",
    noStore,
    requireApiLevel(deps.minApiLevel ?? MIN_API_LEVEL),
    guardMutation,
    limitBody,
  );

  app.get("/api/health", async (c) => {
    await c.env.DB.prepare("SELECT 1").run();
    const body: HealthResponse = { status: "ok" };

    return c.json(body);
  });

  app.route("/", storeAppPushTokenRoutes(deps));
  app.route("/", blockRoutes(deps));
  app.route("/", pushSubscriptionRoutes(deps));
  app.route("/", storyRoutes(deps));
  app.route("/", participantRoutes(deps));
  app.route("/", passageRoutes(deps));
  app.route("/", lastReadPassageRoutes(deps));
  app.route("/", reportRoutes(deps));
  app.route("/", skipRoutes(deps));
  app.route("/", suggestionRoutes(deps));
  app.route("/", liveRoutes(deps));
  app.route("/", userRoutes(deps));
  app.route("/", moderationRoutes(deps));

  return app;
}

export const app = createApp({
  now: () => Date.now(),
  newStoryId: () => newStoryId(),
  suggestionProvider: selectSuggestionProvider,
  contentFilter: () => wordListFilter,
  pushSender: selectPushSender,
  sessionVerifier: selectSessionVerifier,
  reportMailer: selectReportMailer,
  clerkUserDeleter: selectClerkUserDeleter,
  errorReporter: selectErrorReporter,
});
