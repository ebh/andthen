import { describe, expect, it } from "vitest";

import type { ApiFailure } from "../api/api";
import { agreeFailure, lacksLegalDocumentAcceptance } from "./termsOfService";

const rejected = (status: number, code: "bad_request" | "story_full"): ApiFailure => ({
  type: "rejected",
  status,
  code,
});
const missing: ApiFailure = {
  type: "rejected",
  status: 403,
  code: "legal_document_acceptance_missing",
};

describe("lacksLegalDocumentAcceptance", () => {
  it("is true only of a refusal for a missing legal document acceptance", () => {
    expect(lacksLegalDocumentAcceptance(missing)).toBe(true);
    expect(lacksLegalDocumentAcceptance(rejected(409, "story_full"))).toBe(false);
    expect(lacksLegalDocumentAcceptance({ type: "network" })).toBe(false);
  });
});

describe("agreeFailure", () => {
  it("says nothing when the acceptance was recorded", () => {
    expect(agreeFailure({ ok: true, value: null })).toBeNull();
  });

  it("calls this build outdated when the server refuses the version", () => {
    expect(agreeFailure({ ok: false, failure: rejected(400, "bad_request") })).toEqual({
      type: "outdated",
    });
  });

  it("says why otherwise", () => {
    expect(agreeFailure({ ok: false, failure: { type: "network" } })).toEqual({
      type: "failed",
      message: "Can’t reach the server. Check your connection and try again.",
    });
  });
});
