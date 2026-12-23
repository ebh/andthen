import { describe, expect, it } from "vitest";

import type { PassageView } from "../../shared/api";
import { authorsOf, marginNames, storyRows } from "./storyRows";

const passage = (id: string, author: string, startsParagraph = false): PassageView => ({
  id,
  authorId: author,
  authorName: author.toUpperCase(),
  text: id,
  startsParagraph,
  createdAt: 1,
});

const passages = [
  passage("1", "ada", true),
  passage("2", "ada"),
  passage("3", "ben"),
  passage("4", "ada", true),
  passage("5", "ben"),
];
const shape = (firstNew: string | null) =>
  storyRows(passages, firstNew).map(({ passages: inRow, marked, continues }) => ({
    ids: inRow.map(({ id }) => id).join(""),
    marked,
    continues,
  }));

describe("storyRows", () => {
  it("is one row for each paragraph", () => {
    expect(shape(null)).toEqual([
      { ids: "123", marked: false, continues: false },
      { ids: "45", marked: false, continues: false },
    ]);
  });

  it("splits a paragraph at the first new passage", () => {
    expect(shape("5")).toEqual([
      { ids: "123", marked: false, continues: false },
      { ids: "4", marked: false, continues: false },
      { ids: "5", marked: true, continues: true },
    ]);
  });

  it("marks a paragraph that is new from its start", () => {
    expect(shape("4")[1]).toEqual({ ids: "45", marked: true, continues: false });
  });

  it("never marks the first passage of the story", () => {
    expect(shape("1")[0]).toEqual({ ids: "123", marked: false, continues: false });
  });
});

describe("marginNames", () => {
  it("names an author once for passages in a row, and again when they come back", () => {
    const [row] = storyRows([...passages.slice(0, 3), passage("6", "ada")], null);

    expect(row && marginNames(row)).toEqual([
      { passageId: "1", authorId: "ada", authorName: "ADA", run: ["1", "2"] },
      { passageId: "3", authorId: "ben", authorName: "BEN", run: ["3"] },
      { passageId: "6", authorId: "ada", authorName: "ADA", run: ["6"] },
    ]);
  });
});

describe("authorsOf", () => {
  it("lists each author once, in the order they first wrote", () => {
    expect(authorsOf(passages).map(({ authorId }) => authorId)).toEqual(["ada", "ben"]);
  });
});
