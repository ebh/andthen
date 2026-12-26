import type { LegalDocumentId } from "../../shared/legalDocuments";
import { tabStorage } from "../platform/platformTabStorage";

const KEY = "legalDocumentOpened";

/** The legal document last opened from Settings in this tab, for the way back to its link: leaving loads another page. */
export const legalDocumentOpened = {
  keep(id: LegalDocumentId): void {
    tabStorage.write(KEY, id);
  },
  forget(): void {
    tabStorage.write(KEY, "");
  },
  /** Whether it was `id`, once: the next to ask is told no. */
  take(id: LegalDocumentId): boolean {
    const wasOpened = tabStorage.read(KEY) === id;
    if (wasOpened) {
      legalDocumentOpened.forget();
    }

    return wasOpened;
  },
};
