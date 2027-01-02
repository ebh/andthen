import { deleteStaleHandovers } from "./db/handoverRepo";

/** What the daily cron trigger runs: clears up what nobody can use any more. */
export async function runDailyCleanup(env: Pick<Env, "DB">, now: number): Promise<void> {
  await deleteStaleHandovers(env.DB, now);
}
