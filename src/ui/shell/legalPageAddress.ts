import { storeAppConnection } from "../../client/platform/storeAppConnection";
import type { LegalDocumentId } from "../../shared/legalDocuments";
import { legalPageUrl } from "../../shared/legalPageUrl";

/** The full address in a store app, which has no site of its own to start from. */
export function legalPageAddress(id: LegalDocumentId): string {
  return `${storeAppConnection?.origin ?? ""}${legalPageUrl(id)}`;
}
