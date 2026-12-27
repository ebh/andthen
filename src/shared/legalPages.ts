import {
  currentVersion,
  isLegalDocumentId,
  LEGAL_DOCUMENTS,
  type LegalDocumentId,
} from "./legalDocuments.ts";
import { legalPageUrl } from "./legalPageUrl.ts";

export type LegalPage = {
  id: LegalDocumentId;
  version: number;
  /** The output path, relative to `dist`. */
  file: string;
};

/**
 * Every file the build writes: one per version, plus one extra for each document's current
 * version at the address without a version.
 */
export function legalPages(): LegalPage[] {
  const pages: LegalPage[] = [];

  for (const id of legalDocumentIds()) {
    for (const { version } of LEGAL_DOCUMENTS[id].versions) {
      pages.push({ id, version, file: `${fileStem(id)}/v${String(version)}.html` });
    }

    pages.push({ id, version: currentVersion(id).version, file: `${fileStem(id)}.html` });
  }

  return pages;
}

export function legalPageTitle(id: LegalDocumentId, version: number): string {
  return `${LEGAL_DOCUMENTS[id].title}, version ${String(version)}`;
}

export type LegalVersionListEntry = {
  label: string;
  /** The version's address, or `null` for the version on the page. */
  href: string | null;
};

/** Every version of a document, as listed on the page that shows the version `shown`. */
export function legalVersionList(id: LegalDocumentId, shown: number): LegalVersionListEntry[] {
  const current = currentVersion(id).version;

  return LEGAL_DOCUMENTS[id].versions.map(({ version, effectiveOn }) => {
    const label = `Version ${String(version)}${version === current ? " (current)" : ""}, effective ${effectiveOn}`;
    return version === shown
      ? { label: `${label} (this page)`, href: null }
      : { label, href: legalPageUrl(id, version) };
  });
}

function fileStem(id: LegalDocumentId): string {
  return `legal/${id}`;
}

function legalDocumentIds(): LegalDocumentId[] {
  return Object.keys(LEGAL_DOCUMENTS).filter(isLegalDocumentId);
}
