import type { PassageView } from "../../shared/api";

export interface StoryRow {
  id: string;
  passages: PassageView[];
  marked: boolean;
  continues: boolean;
}

export interface MarginName {
  passageId: string;
  authorId: string;
  authorName: string;
  run: string[];
}

export function storyRows(
  passages: readonly PassageView[],
  firstNewPassageId: string | null,
): StoryRow[] {
  const rows: StoryRow[] = [];
  for (const passage of passages) {
    const current = rows.at(-1);
    const marked = passage.id === firstNewPassageId && current !== undefined;
    if (current === undefined || passage.startsParagraph || marked) {
      rows.push({
        id: passage.id,
        passages: [passage],
        marked,
        continues: current !== undefined && !passage.startsParagraph,
      });
    } else {
      current.passages.push(passage);
    }
  }

  return rows;
}

export function marginNames(row: StoryRow): MarginName[] {
  const names: MarginName[] = [];
  for (const { id, authorId, authorName } of row.passages) {
    const current = names.at(-1);
    if (current?.authorId === authorId) {
      current.run.push(id);
    } else {
      names.push({ passageId: id, authorId, authorName, run: [id] });
    }
  }

  return names;
}

export function authorsOf(
  passages: readonly PassageView[],
): { authorId: string; authorName: string }[] {
  const authors = new Map<string, string>();
  for (const { authorId, authorName } of passages) {
    authors.set(authorId, authorName);
  }

  return [...authors].map(([authorId, authorName]) => ({ authorId, authorName }));
}
