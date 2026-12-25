import type { ApiFailure, ApiResult } from "../api/api";
import { describeFailure } from "./messages";

/** Why an acceptance was not recorded. `outdated`: the server no longer takes the version sent. */
export type AgreeFailure = { type: "outdated" } | { type: "failed"; message: string };

/** Whether a write was refused for a legal document acceptance the user has yet to give. */
export function lacksLegalDocumentAcceptance(failure: ApiFailure): boolean {
  return failure.type === "rejected" && failure.code === "legal_document_acceptance_missing";
}

/** What the terms page does after asking to record the acceptance. Null when it was recorded. */
export function agreeFailure(result: ApiResult<unknown>): AgreeFailure | null {
  if (result.ok) {
    return null;
  }

  const { failure } = result;
  return failure.type === "rejected" && failure.code === "bad_request"
    ? { type: "outdated" }
    : { type: "failed", message: describeFailure(failure) };
}
