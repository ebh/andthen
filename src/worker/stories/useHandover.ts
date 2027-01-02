import type {
  PreviewHandoverRequest,
  PreviewHandoverResponse,
  RedeemHandoverRequest,
  RedeemHandoverResponse,
} from "../../shared/api";
import { normaliseHandoverSecret } from "../../shared/handover";
import { HANDOVER_ATTEMPTS } from "../config";
import {
  describePerson,
  findHandover,
  hasNothing,
  isLinkedDevice,
  takeOverUser,
  useHandoverAsSameUser,
} from "../db/handoverRepo";
import type { HandoverRow, UserRow } from "../db/rows";
import { loadOpening } from "../db/storyRepo";
import type { MergeReason } from "../db/typeSchemas";
import { findUserByClerkUserId, findUserById, mergeUserInto } from "../db/userRepo";
import { hashHandoverSecret } from "../http/cookies";
import { ApiError, type AppContext } from "../http/http";
import {
  findDeviceUser,
  findSession,
  newAccountUser,
  requireStoreAppTokenHash,
  type MeDeps,
  type VerifiedSession,
} from "../http/me";
import type { LeaveDeps } from "./leave";
import { leaveSharedAndMerge } from "./mergeUsers";

export type HandoverDeps = MeDeps & LeaveDeps;

/** The app that asks, and who it is now: its account when it is signed in, else its device user. */
interface App {
  tokenHash: string;
  session: VerifiedSession | null;
  user: UserRow | null;
}

/** A handover that holds, and its two people. `maker` is the app's own user once it has been used. */
interface Situation {
  app: App;
  handover: HandoverRow;
  maker: UserRow;
}

/** Says whom a handover would make the app, and uses nothing up. */
export async function previewHandover(
  c: AppContext,
  deps: HandoverDeps,
  request: PreviewHandoverRequest,
): Promise<PreviewHandoverResponse> {
  const situation = await readSituation(c, deps, request, deps.now());
  const { handover, maker } = situation;
  const { displayName, storyCount } = await describePerson(c.env.DB, maker.id, handover.storyId);
  const opening = handover.storyId === null ? null : await loadOpening(c.env.DB, handover.storyId);

  return {
    displayName,
    storyId: handover.storyId,
    opening: opening?.text ?? null,
    openingAuthorId: opening?.authorId ?? null,
    ...(opening?.removed === true && { openingRemoved: true }),
    storyCount,
    needsMerge: (await outcomeFor(c, situation)) === "merge",
  };
}

/**
 * Makes the app the browser's user, or puts the two together once the person has agreed to it. The
 * same app gets the same answer again until the handover expires. Throws `handover_invalid` for a
 * handover that does not hold, `handover_needs_merge` for want of that yes, and `stale_turn` when
 * other writes keep getting in first.
 */
export async function redeemHandover(
  c: AppContext,
  deps: HandoverDeps,
  request: RedeemHandoverRequest,
  { attemptsLeft, now } = { attemptsLeft: HANDOVER_ATTEMPTS, now: deps.now() },
): Promise<RedeemHandoverResponse> {
  const situation = await readSituation(c, deps, request, now);
  const { app, handover } = situation;
  if (handover.usedByTokenHash !== null) {
    return {
      storyId: handover.storyId,
      ...(handover.unsentPassage !== null && { unsentPassage: handover.unsentPassage }),
      canUndo: handover.mergedStories === 0 && (await isLinkedDevice(c.env.DB, app.tokenHash)),
    };
  }
  if (attemptsLeft === 0) {
    throw new ApiError("stale_turn");
  }

  // Either it is used now and the next round answers, or someone changed and it is weighed again.
  await carryOut(c, deps, situation, { agreed: request.mergeStories === true, now });

  return redeemHandover(c, deps, request, { attemptsLeft: attemptsLeft - 1, now });
}

// Every reason a secret fails gets one answer, so that a guess learns nothing. Nothing here tells a
// wrong code from a used one, or an app-started pass without its secret from no pass at all.
async function readSituation(
  c: AppContext,
  deps: HandoverDeps,
  { secret, appSecret }: PreviewHandoverRequest,
  now: number,
): Promise<Situation> {
  const app = await readApp(c, deps);
  const handover = await findBySecret(c, secret, now);
  const challenge = appSecret === undefined ? null : await hashHandoverSecret(appSecret);
  // Both ways: without its secret an app-started pass could be a stolen one, and with one a pass that
  // anyone can make would look as if the app had asked for it.
  if (handover === null || handover.challenge !== challenge) {
    throw new ApiError("handover_invalid");
  }
  if (app.user !== null && app.user.suspendedAt !== null) {
    throw new ApiError("user_suspended");
  }
  const maker = await findUserById(c.env.DB, handover.userId);
  if (maker === null || !mayUse(app, handover, maker)) {
    throw new ApiError("handover_invalid");
  }

  return { app, handover, maker };
}

async function readApp(c: AppContext, deps: HandoverDeps): Promise<App> {
  const tokenHash = await requireStoreAppTokenHash(c);
  const session = await findSession(c, deps);
  const user =
    session === null
      ? await findDeviceUser(c)
      : await findUserByClerkUserId(c.env.DB, session.clerkUserId);

  return { tokenHash, session, user };
}

async function findBySecret(
  c: AppContext,
  secret: string,
  now: number,
): Promise<HandoverRow | null> {
  const normalised = normaliseHandoverSecret(secret);

  return normalised === null
    ? null
    : findHandover(c.env.DB, await hashHandoverSecret(normalised), now);
}

// A used one answers only the app that used it, and only while that app is still who it made it. An
// unused one needs a maker who may still hand themselves over.
function mayUse(app: App, handover: HandoverRow, maker: UserRow): boolean {
  return handover.usedByTokenHash === null
    ? maker.clerkUserId === null && maker.suspendedAt === null
    : handover.usedByTokenHash === app.tokenHash && app.user?.id === maker.id;
}

type Outcome = "same_user" | "take_over" | "fold_in_app" | "merge";

async function outcomeFor(c: AppContext, { app, maker }: Situation): Promise<Outcome> {
  if (app.user?.id === maker.id) {
    return "same_user";
  }
  if (app.session !== null || (app.user !== null && app.user.clerkUserId !== null)) {
    return "merge";
  }
  if (app.user === null) {
    return "take_over";
  }

  return (await hasNothing(c.env.DB, app.user.id)) ? "fold_in_app" : "merge";
}

async function carryOut(
  c: AppContext,
  deps: HandoverDeps,
  situation: Situation,
  { agreed, now }: { agreed: boolean; now: number },
): Promise<void> {
  const { app, handover, maker } = situation;
  const { secretHash, type, browserTokenHash } = handover;
  const used = { secretHash, type, appTokenHash: app.tokenHash };
  const outcome = await outcomeFor(c, situation);
  if (outcome === "same_user") {
    await useHandoverAsSameUser(c.env.DB, { ...used, userId: maker.id, now });
    return;
  }
  if (outcome === "take_over") {
    await takeOverUser(c.env.DB, { ...used, userId: maker.id, now });
    return;
  }
  if (outcome === "fold_in_app" && app.user !== null) {
    const handoverUsed = { ...used, appIsDevice: true };
    await mergeUserInto(c.env.DB, app.user, maker.id, {
      type: "empty_app",
      handover: handoverUsed,
      now,
    });
    return;
  }
  if (!agreed) {
    throw new ApiError("handover_needs_merge");
  }

  const into = await requireAppUser(c, deps, app);
  const reason: MergeReason = {
    type: "handover",
    handover: { ...used, browserTokenHash, appIsDevice: app.session === null },
    now,
  };
  await leaveSharedAndMerge(c, deps, maker, into.id, reason);
}

// Someone who signed in to a new account has no user yet.
async function requireAppUser(c: AppContext, deps: HandoverDeps, app: App): Promise<UserRow> {
  if (app.user !== null) {
    return app.user;
  }
  if (app.session === null) {
    throw new Error("An app with no user and no session has nothing to merge into");
  }

  return newAccountUser(c, deps, app.session);
}
