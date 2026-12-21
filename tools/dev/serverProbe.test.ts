import { describe, expect, it } from "vitest";

import { assertAnswers, notAnsweringMessage } from "./serverProbe.ts";

const refuse = (): Promise<never> => Promise.reject(new Error("ECONNREFUSED"));

describe("assertAnswers", () => {
  it("asks the path on the origin and passes when anything answers", async () => {
    const asked: string[] = [];

    await assertAnswers("Worker", "http://localhost:8787", "/api/health", (url) => {
      asked.push(url);

      return Promise.resolve({ status: 500 });
    });

    expect(asked).toEqual(["http://localhost:8787/api/health"]);
  });

  it("says which server is not answering, and to start pnpm dev", async () => {
    await expect(assertAnswers("Worker", "http://localhost:8787", "/x", refuse)).rejects.toThrow(
      notAnsweringMessage("Worker", "http://localhost:8787"),
    );
    expect(notAnsweringMessage("Metro server", "http://localhost:8081")).toContain(
      "Metro server at http://localhost:8081 isn't answering. Start `pnpm dev`",
    );
  });
});
