import { Hono } from "hono";

import {
  createHandoverRequestSchema,
  previewHandoverRequestSchema,
  redeemHandoverRequestSchema,
  type CreateHandoverRequest,
  type CreateHandoverResponse,
} from "../../shared/api";
import { HANDOVER_LIFETIME_MS, newCode, newPass } from "../../shared/handover";
import { HANDOVER_SECRET_ATTEMPTS } from "../config";
import { createHandover, undoHandover } from "../db/handoverRepo";
import { hashHandoverSecret } from "../http/cookies";
import { ApiError, parseJsonBody, type AppContext } from "../http/http";
import {
  findDeviceTokenHash,
  findDeviceUser,
  findSession,
  requireStoreAppTokenHash,
  type MeDeps,
} from "../http/me";
import { requireStory } from "../stories/storyRequest";
import { previewHandover, redeemHandover, type HandoverDeps } from "../stories/useHandover";

export function handoverRoutes(deps: HandoverDeps): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  // No `Location`: nothing can be read back, and the address would hold the secret.
  routes.post("/api/handovers", async (c) => {
    const body = await parseJsonBody(c, createHandoverRequestSchema);
    // The maker need not be in the story: someone can have typed there before joining it.
    if (body.storyId !== undefined) {
      await requireStory(c, body.storyId);
    }

    return c.json(await makeHandover(c, deps, body, HANDOVER_SECRET_ATTEMPTS), 201);
  });

  // A POST, so that the secret is in no address and no log.
  routes.post("/api/handovers/preview", async (c) => {
    const body = await parseJsonBody(c, previewHandoverRequestSchema);

    return c.json(await previewHandover(c, deps, body));
  });

  routes.post("/api/handovers/redeem", async (c) => {
    const body = await parseJsonBody(c, redeemHandoverRequestSchema);

    return c.json(await redeemHandover(c, deps, body));
  });

  // Undoes a handover: the app is nobody again, and what it added stays with the user it was. The
  // app takes its push address off that user first, because nothing here ties one to a device.
  routes.delete("/api/users/me/device-token", async (c) => {
    const tokenHash = await requireStoreAppTokenHash(c);
    const user = await findDeviceUser(c);
    if (user === null || !(await undoHandover(c.env.DB, tokenHash, user.id))) {
      throw new ApiError("not_found");
    }

    return c.body(null, 204);
  });

  return routes;
}

// Checks who asks on each attempt, as a refused write can mean that they changed, or that another
// handover has the same code.
async function makeHandover(
  c: AppContext,
  deps: MeDeps,
  request: CreateHandoverRequest,
  attemptsLeft: number,
): Promise<CreateHandoverResponse> {
  const { type, storyId, unsentPassage } = request;
  const session = await findSession(c, deps);
  const maker = await findDeviceUser(c);
  if (session !== null || (maker !== null && maker.clerkUserId !== null)) {
    throw new ApiError("handover_needs_sign_in");
  }
  const browserTokenHash = await findDeviceTokenHash(c);
  if (maker === null || browserTokenHash === null) {
    throw new ApiError("not_found");
  }
  if (maker.suspendedAt !== null) {
    throw new ApiError("user_suspended");
  }
  if (attemptsLeft === 0) {
    throw new Error("Every new handover secret was taken");
  }

  const secret = type === "typed" ? newCode(randomBytes) : newPass(randomBytes);
  const createdAt = deps.now();
  const expiresAt = createdAt + HANDOVER_LIFETIME_MS[type];
  const created = await createHandover(c.env.DB, {
    secretHash: await hashHandoverSecret(secret),
    type,
    challenge: request.type === "app_started" ? request.challenge : null,
    userId: maker.id,
    storyId: storyId ?? null,
    browserTokenHash,
    unsentPassage: unsentPassage ?? null,
    createdAt,
    expiresAt,
  });

  return created ? { secret, expiresAt } : makeHandover(c, deps, request, attemptsLeft - 1);
}

function randomBytes(count: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(count));
}
