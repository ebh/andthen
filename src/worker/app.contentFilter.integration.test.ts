import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { app } from "./app";
import { WORD_LIST } from "./contentFilter/wordList";
import { accepting, COPYRIGHT_TERMS_VERSION, createBrowser, nameInTest } from "./testing/browser";
import { createTestEnv, type TestEnv } from "./testing/testEnv";

describe("the exported app", () => {
  let testEnv: TestEnv;

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  // Pins that the app is wired to the word list, which the route tests stand in for.
  it("refuses a listed word", async () => {
    const [listed = ""] = WORD_LIST;
    const ana = await accepting(createBrowser(app, testEnv.env));

    const response = await ana.post("/api/stories", {
      copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
      displayName: nameInTest("Ana"),
      opening: `A ${listed}.`,
    });

    expect(await response.json()).toEqual({
      error: "text_not_allowed",
      field: "opening",
      words: `${listed}.`,
    });
  });
});
