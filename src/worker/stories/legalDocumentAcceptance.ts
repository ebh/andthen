import {
  COPYRIGHT_TERMS_ID,
  currentVersion,
  missingCopyrightTermsLegalDocumentAcceptances,
  missingLegalDocumentAcceptances,
  type LegalDocumentVersion,
} from "../../shared/legalDocuments";
import type { UserRow } from "../db/rows";
import {
  loadPerUserLegalDocumentAcceptances,
  loadStoryLegalDocumentAcceptances,
} from "../db/legalDocumentAcceptanceRepo";
import type { Db } from "../db/storyRepo";
import type { NewLegalDocumentAcceptance } from "../db/typeSchemas";
import { ApiError, type AppContext } from "../http/http";
import { resolveMe, type MeDeps } from "../http/me";
import { newId } from "../ids";

/**
 * The requesting user, who has accepted the current terms of service. Throws
 * `legal_document_acceptance_missing` for anyone else, including a request with no user yet, so it
 * never creates one.
 */
export async function requireTermsOfServiceLegalDocumentAcceptance(
  c: AppContext,
  deps: MeDeps,
): Promise<UserRow> {
  const me = await requireUserToAccept(c, deps);
  await requireTermsOfServiceLegalDocumentAcceptanceOf(c.env.DB, me.id);

  return me;
}

/**
 * The requesting user, for a request that may send their yes to the terms of service with it.
 * Refuses a request with no user as not having accepted them, so it never creates one: a user made
 * by a request whose answer is lost would be lost with it.
 */
export async function requireUserToAccept(c: AppContext, deps: MeDeps): Promise<UserRow> {
  const me = await resolveMe(c, deps);
  if (me === null) {
    throw missing();
  }

  return me;
}

/** As `requireTermsOfServiceLegalDocumentAcceptance`, for a user the route has already found. */
export async function requireTermsOfServiceLegalDocumentAcceptanceOf(
  db: Db,
  userId: string,
): Promise<void> {
  await requireTermsOfServiceHeldOrSent(db, userId, undefined, 0);
}

/**
 * What the request has to record of the terms of service: nothing when the user holds the current
 * one, and their yes to `sentVersion` when that is it. Throws
 * `legal_document_acceptance_missing` otherwise. A version sent accepts no other document.
 */
export async function requireTermsOfServiceHeldOrSent(
  db: Db,
  userId: string,
  sentVersion: number | undefined,
  now: number,
): Promise<NewLegalDocumentAcceptance[]> {
  const held = await loadPerUserLegalDocumentAcceptances(db, userId);

  return missingLegalDocumentAcceptances(held).map(({ legalDocumentId, version }) => {
    if (legalDocumentId !== "terms-of-service" || version !== sentVersion) {
      throw missing();
    }

    return { id: newId(), userId, legalDocumentId, version, storyId: null, acceptedAt: now };
  });
}

/** Refuses a request that does not accept the current copyright terms. */
export function requireCurrentCopyrightTerms(version: number | undefined): void {
  if (version !== currentVersion(COPYRIGHT_TERMS_ID).version) {
    throw missing();
  }
}

/** What a user still has to accept before they can rejoin a story. */
export async function missingStoryLegalDocumentAcceptances(
  db: Db,
  userId: string,
  storyId: string,
): Promise<LegalDocumentVersion[]> {
  return missingCopyrightTermsLegalDocumentAcceptances(
    await loadStoryLegalDocumentAcceptances(db, userId, storyId),
  );
}

/** A user's yes to the current copyright terms for one story, to be written with their participant. */
export function copyrightTermsLegalDocumentAcceptance(
  userId: string,
  storyId: string,
  acceptedAt: number,
): NewLegalDocumentAcceptance {
  return {
    id: newId(),
    userId,
    legalDocumentId: COPYRIGHT_TERMS_ID,
    version: currentVersion(COPYRIGHT_TERMS_ID).version,
    storyId,
    acceptedAt,
  };
}

function missing(): ApiError {
  return new ApiError("legal_document_acceptance_missing");
}
