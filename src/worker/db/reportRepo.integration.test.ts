import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { newStoryState } from "../../shared/turnOrder";
import { copyrightTermsLegalDocumentAcceptance } from "../stories/legalDocumentAcceptance";
import { createTestEnv, type TestEnv } from "../testing/testEnv";
import { insertUser } from "../testing/users";
import { createReport, findReportablePassage } from "./reportRepo";
import { createStory } from "./storyRepo";

describe("reportRepo", () => {
  let testEnv: TestEnv;
  let db: Env["DB"];

  beforeAll(async () => {
    testEnv = await createTestEnv();
    db = testEnv.env.DB;
    await insertUser(db, "author", "Ana");
    await insertUser(db, "reader");
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  /** The author's story, whose opening is `o-<storyId>`. */
  const startStory = (storyId: string) =>
    createStory(db, {
      storyId,
      now: 1,
      state: newStoryState(),
      creator: { id: `p-${storyId}`, position: 0, userId: "author" },
      displayName: null,
      opening: { id: `o-${storyId}`, text: "Once." },
      legalDocumentAcceptance: copyrightTermsLegalDocumentAcceptance("author", storyId, 1),
    });

  it("finds a passage only in its own story", async () => {
    await startStory("rep01");

    expect(await findReportablePassage(db, "rep01", "o-rep01")).toEqual({ authorId: "author" });
    expect(await findReportablePassage(db, "other", "o-rep01")).toBeNull();
  });

  it("writes nothing when the passage was removed after it was found", async () => {
    await startStory("rep02");
    await db.prepare("UPDATE passages SET removed_at = 1 WHERE id = 'o-rep02'").run();

    const report = await createReport(db, {
      id: "report-1",
      reporterId: "reader",
      storyId: "rep02",
      passageId: "o-rep02",
      reason: "other",
      createdAt: 5,
    });

    expect(report).toBeNull();
    const written = await db.prepare("SELECT id FROM reports WHERE passage_id = 'o-rep02'").all();
    expect(written.results).toEqual([]);
  });
});
