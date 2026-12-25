/// <reference types="node" />
import { createHash, timingSafeEqual } from "node:crypto";

import { z } from "zod";

import { MODERATION_SECRET_MIN_LENGTH } from "../../shared/moderationApi";

// A Worker secret, so the generated `Env` type does not list it. A short one refuses everyone.
const moderatorConfigSchema = z.object({
  MODERATION_SECRET: z.string().min(MODERATION_SECRET_MIN_LENGTH),
});

// Hashed first, so both sides are the same length and the comparison takes the same time whatever
// was sent.
function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Whether an `Authorization` header carries this environment's moderation secret. */
export function isModerator(env: object, authorization: string | undefined): boolean {
  const config = moderatorConfigSchema.safeParse(env);
  if (!config.success || authorization === undefined) {
    return false;
  }

  return timingSafeEqual(digest(authorization), digest(`Bearer ${config.data.MODERATION_SECRET}`));
}
