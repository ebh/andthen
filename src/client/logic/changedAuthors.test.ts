import { describe, expect, it, vi } from "vitest";

import { whenAuthorsChange } from "./changedAuthors";

describe("whenAuthorsChange", () => {
  it.each([
    { name: "the same authors", authors: ["u1", "u2"], reports: 1 },
    {
      name: "the same authors in another order, repeated",
      authors: ["u2", "u1", "u2"],
      reports: 1,
    },
    { name: "one more author", authors: ["u1", "u2", "u3"], reports: 2 },
    { name: "one author fewer", authors: ["u1"], reports: 2 },
    { name: "as many authors, one of them new", authors: ["u1", "u3"], reports: 2 },
    { name: "nobody", authors: [], reports: 2 },
  ])("after two authors, $name makes $reports report(s)", ({ authors, reports }) => {
    const report = vi.fn<(userIds: readonly string[]) => void>();
    const authorsShown = whenAuthorsChange(report);
    authorsShown(["u1", "u2"]);

    authorsShown(authors);

    expect(report).toHaveBeenCalledTimes(reports);
  });

  it("reports each author once", () => {
    const report = vi.fn<(userIds: readonly string[]) => void>();

    whenAuthorsChange(report)(["u1", "u2", "u1"]);

    expect(report).toHaveBeenCalledWith(["u1", "u2"]);
  });
});
