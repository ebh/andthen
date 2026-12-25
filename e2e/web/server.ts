/** Shared by the Playwright config and `prepare.ts`. */

/** Where the e2e run keeps its local D1, apart from `.wrangler/state` that `pnpm dev` uses. */
export const E2E_STATE_DIR = ".wrangler/e2e-state";

/** The moderation secret of the e2e Worker, which only ever serves this machine's test database. */
export const E2E_MODERATION_SECRET = "e2e-moderation-secret-for-a-local-database";
