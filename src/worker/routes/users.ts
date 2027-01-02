import { Hono } from "hono";

import {
  createLegalDocumentAcceptanceRequestSchema,
  emptyRequestSchema,
  renameRequestSchema,
  type CreateLegalDocumentAcceptanceResponse,
  type MeResponse,
  type RenameResponse,
} from "../../shared/api";
import {
  isCurrentPerUserLegalDocument,
  missingLegalDocumentAcceptances,
} from "../../shared/legalDocuments";
import { MERGE_ATTEMPTS } from "../config";
import { isDeletedClerkUser } from "../db/deletionRepo";
import {
  loadPerUserLegalDocumentAcceptances,
  saveLegalDocumentAcceptance,
} from "../db/legalDocumentAcceptanceRepo";
import { renameUser } from "../db/storyRepo";
import * as userRepo from "../db/userRepo";
import type { ContentFilter } from "../contentFilter/contentFilter";
import type { UserRow } from "../db/rows";
import type { ClerkUserDeleter } from "../http/clerkUsers";
import { expireBrowserToken, hashClerkUserId } from "../http/cookies";
import { ApiError, parseJsonBody, type AppContext } from "../http/http";
import { refreshRoom } from "../http/live";
import { newId } from "../ids";
import { requireAllowedText } from "../stories/allowedText";
import { eraseRequester } from "../stories/eraseRequester";
import { leaveStoryAsUser, releaseReservationAsUser, type LeaveDeps } from "../stories/leave";
import { requireDisplayName, settleNamesInStories } from "../stories/storyRequest";
import { leaveEveryStory } from "../stories/suspend";
import { requireNotSuspended } from "../stories/suspension";
import {
  findDeviceUser,
  findSession,
  requireMe,
  requireOrCreateMe,
  requireSession,
  resolveMe,
  type MeDeps,
} from "../http/me";

export type UserDeps = MeDeps &
  LeaveDeps & {
    /** The content filter for this request's bindings. */
    contentFilter: (env: Env) => ContentFilter;
    /** The deleter for this request's bindings, or null when they can't delete a Clerk user. */
    clerkUserDeleter: (env: Env) => ClerkUserDeleter | null;
  };

export function userRoutes(deps: UserDeps): Hono<{ Bindings: Env }> {
  const routes = new Hono<{ Bindings: Env }>();

  // Only reads: no cookie is issued or user created. A request with no user has no name yet and
  // has accepted no legal document.
  routes.get("/api/users/me", async (c) => {
    const me = await resolveMe(c, deps);
    const legalDocumentAcceptances =
      me === null ? [] : await loadPerUserLegalDocumentAcceptances(c.env.DB, me.id);
    const response: MeResponse = {
      displayName: me?.displayName ?? null,
      missingLegalDocumentAcceptances: missingLegalDocumentAcceptances(legalDocumentAcceptances),
      // Someone signed in always has something to delete: the account itself.
      holdsData: me !== null || (await findSession(c, deps)) !== null,
      suggestionConsent: me !== null && me.suggestionConsentAt !== null,
    };

    return c.json(response);
  });

  // Makes the user and its cookie when there is none, so that a later request whose answer is lost
  // can be sent again by the same person.
  routes.put("/api/users/me", async (c) => {
    await parseJsonBody(c, emptyRequestSchema);
    await requireOrCreateMe(c, deps);

    return c.body(null, 204);
  });

  routes.patch("/api/users/me", async (c) => {
    const body = await parseJsonBody(c, renameRequestSchema);
    await requireNotSuspended(c, deps);
    const me = await requireMe(c, deps);
    const displayName = requireDisplayName(me, {
      displayName: body.displayName,
      useDisplayNameIn:
        body.useDisplayNameIn === "all_stories" ? "all_stories" : "this_and_future_stories",
    });
    await requireAllowedText(deps.contentFilter(c.env), "display_name", displayName.displayName);

    if (!(await renameUser(c.env.DB, me.id, displayName))) {
      // Suspended, deleted or merged into an account since they were read.
      await requireNotSuspended(c, deps);
      throw new ApiError("not_found");
    }
    const response: RenameResponse =
      displayName.useDisplayNameIn === "all_stories"
        ? await settleNamesInStories(c, me.id, displayName)
        : { renamedStoryCount: 0, storiesWithNameTaken: [] };

    return c.json(response);
  });

  // Deletes what we hold of whoever asks. The Clerk user ID comes from the session and never from
  // our row, so that a repeat still deletes the Clerk user once the row is empty.
  routes.delete("/api/users/me", async (c) => {
    const session = await findSession(c, deps);
    const account =
      session === null ? null : { session, deleteClerkUser: requireClerkUserDeleter(c, deps) };

    await eraseRequester(c, deps, session);
    expireBrowserToken(c);
    // Our data is gone by now, so this answer asks for the call again.
    if (account !== null && !(await account.deleteClerkUser(account.session.clerkUserId))) {
      throw new ApiError("internal_error");
    }

    return c.body(null, 204);
  });

  // The body is checked before the user is looked up, so a refused request creates no user. Nothing
  // here is turn-guarded, so a repeat is another row rather than a conflict.
  routes.post("/api/users/me/legal-document-acceptances", async (c) => {
    const { legalDocumentId, version } = await parseJsonBody(
      c,
      createLegalDocumentAcceptanceRequestSchema,
    );
    if (!isCurrentPerUserLegalDocument(legalDocumentId, version)) {
      throw new ApiError("bad_request");
    }

    const me = await requireOrCreateMe(c, deps);
    const legalDocumentAcceptanceId = newId();
    const saved = await saveLegalDocumentAcceptance(c.env.DB, {
      id: legalDocumentAcceptanceId,
      userId: me.id,
      legalDocumentId,
      version,
      storyId: null,
      acceptedAt: deps.now(),
    });
    // They deleted their data after they were read.
    if (!saved) {
      throw new ApiError("not_found");
    }
    const response: CreateLegalDocumentAcceptanceResponse = { legalDocumentAcceptanceId };

    c.header("Location", `/api/users/me/legal-document-acceptances/${legalDocumentAcceptanceId}`);

    return c.json(response, 201);
  });

  // Only a yes is kept, so there is nothing to send and a repeat changes nothing.
  routes.put("/api/users/me/suggestion-consent", async (c) => {
    await parseJsonBody(c, emptyRequestSchema);
    const me = await requireMe(c, deps);
    // A merge can delete the device user after it was read.
    if (!(await userRepo.saveSuggestionConsent(c.env.DB, me.id, deps.now()))) {
      throw new ApiError("not_found");
    }

    return c.body(null, 204);
  });

  routes.delete("/api/users/me/suggestion-consent", async (c) => {
    const me = await requireMe(c, deps);
    // A merge can delete the device user after it was read.
    if (!(await userRepo.withdrawSuggestionConsent(c.env.DB, me.id))) {
      throw new ApiError("not_found");
    }

    return c.body(null, 204);
  });

  // The client calls this after sign-in and again on every load while signed in, so an
  // interrupted merge finishes on the next call. Every step below is safe to repeat.
  routes.put("/api/users/me/account", async (c) => {
    const session = await requireSession(c, deps);
    await parseJsonBody(c, emptyRequestSchema);

    await addDeviceUser(c, deps, session.clerkUserId, MERGE_ATTEMPTS);

    return c.body(null, 204);
  });

  return routes;
}

// Asked before anything changes, so that an environment that can't finish a deletion starts none.
function requireClerkUserDeleter(c: AppContext, deps: UserDeps): ClerkUserDeleter {
  const deleter = deps.clerkUserDeleter(c.env);
  if (deleter === null) {
    throw new Error("CLERK_SECRET_KEY is not set, so nothing was deleted");
  }

  return deleter;
}

// Reads the device user afresh on each attempt, because a merge refuses a device user that was
// named after it was read. Gives up with `stale_turn`, as a leave does, so the client calls again.
async function addDeviceUser(
  c: AppContext,
  deps: UserDeps,
  clerkUserId: string,
  attemptsLeft: number,
): Promise<void> {
  if (attemptsLeft === 0) {
    throw new ApiError("stale_turn");
  }
  if (await isDeletedClerkUser(c.env.DB, await hashClerkUserId(clerkUserId))) {
    throw new ApiError("invalid_session_token");
  }

  const deviceUser = await findDeviceUser(c);
  if (deviceUser === null) {
    return;
  }

  if (!(await attachAccount(c, deps, deviceUser, clerkUserId))) {
    await addDeviceUser(c, deps, clerkUserId, attemptsLeft - 1);
  }
}

// The device user's browser token is cleared when it becomes the account user, so a repeated
// call finds no device user and does nothing. False when the merge found the device user changed.
async function attachAccount(
  c: AppContext,
  deps: UserDeps,
  deviceUser: UserRow,
  clerkUserId: string,
): Promise<boolean> {
  const accountUser = await userRepo.findUserByClerkUserId(c.env.DB, clerkUserId);
  if (accountUser?.id === deviceUser.id) {
    return true;
  }
  // The account may be claimed between the lookup and the update; the update then writes nothing.
  if (
    accountUser === null &&
    (await userRepo.attachAccount(
      c.env.DB,
      deviceUser.id,
      clerkUserId,
      await hashClerkUserId(clerkUserId),
    ))
  ) {
    return true;
  }

  const holder = accountUser ?? (await userRepo.findUserByClerkUserId(c.env.DB, clerkUserId));
  // Either user was deleted after it was read. The next attempt reads them again.
  if (holder === null) {
    return false;
  }

  return mergeDeviceUserInto(c, deps, deviceUser, holder);
}

// A suspended user is in no story, and the merged user is suspended if either of the two was. So
// both are marked, then taken out of every story, before the rows move. Every step is safe to
// repeat, so a call cut short finishes on the next one.
async function suspendBoth(
  c: AppContext,
  deps: UserDeps,
  deviceUser: UserRow,
  accountUser: UserRow,
): Promise<void> {
  const now = deps.now();
  await userRepo.suspendUser(c.env.DB, deviceUser.id, now);
  await userRepo.suspendUser(c.env.DB, accountUser.id, now);
  await leaveEveryStory(c, deps, deviceUser.id, { intoUserId: accountUser.id });
  await leaveEveryStory(c, deps, accountUser.id);
}

// A story can't hold both users as writers, so the device user leaves the shared ones. A leave
// clears the last read passage, so each one hands it to the account user's participant. The device
// user's rows then move to the account user: the left row in a shared story ties it to the account
// user, which a full merge of the two participants can later find. A turn that one of them reserved
// in a story where the other writes is given up, because nobody can be both.
async function mergeDeviceUserInto(
  c: AppContext,
  deps: UserDeps,
  deviceUser: UserRow,
  accountUser: UserRow,
): Promise<boolean> {
  if (deviceUser.suspendedAt !== null || accountUser.suspendedAt !== null) {
    await suspendBoth(c, deps, deviceUser, accountUser);
  }

  const shared = await userRepo.storiesWithBothActive(c.env.DB, deviceUser.id, accountUser.id);
  await Promise.all(
    shared.map((storyId) =>
      leaveStoryAsUser(c, deps, { storyId, userId: deviceUser.id, intoUserId: accountUser.id }),
    ),
  );

  const reservations = await userRepo.reservationsToReleaseBeforeMerge(
    c.env.DB,
    deviceUser.id,
    accountUser.id,
  );
  await Promise.all(
    reservations.map((reservation) => releaseReservationAsUser(c, deps, reservation)),
  );

  const changedStories = await userRepo.mergeUserInto(c.env.DB, deviceUser, accountUser.id);
  for (const { id, turnVersion } of changedStories ?? []) {
    refreshRoom(c, id, turnVersion);
  }

  return changedStories !== null;
}
