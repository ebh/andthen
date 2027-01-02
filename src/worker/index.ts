import { app } from "./app";
import { runDailyCleanup } from "./scheduled";

export { StoryRoom } from "./storyRoom";

export default {
  fetch: app.fetch,
  scheduled: (controller, env) => runDailyCleanup(env, controller.scheduledTime),
} satisfies ExportedHandler<Env>;
