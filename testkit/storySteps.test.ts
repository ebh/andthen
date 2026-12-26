import { describe, expect, it } from "vitest";

import { COPYRIGHT_TERMS_ID, currentVersion } from "../src/shared/legalDocuments.ts";
import { storySteps, type Transport } from "./storySteps.ts";

interface Sent {
  method: string;
  path: string;
  contentType: string | null;
  body: unknown;
}

const VIEW = {
  passages: [],
  participants: [],
  turn: { holderId: "p1", endsAt: 5, version: 7 },
  me: "p1",
};

/** A transport that records what it was sent and answers with `answers`, one per request. */
function recording(...answers: Response[]): { send: Transport; sent: Sent[] } {
  const sent: Sent[] = [];
  const send: Transport = async (request) => {
    const text = await request.text();
    sent.push({
      method: request.method,
      path: new URL(request.url).pathname,
      contentType: request.headers.get("Content-Type"),
      body: text === "" ? undefined : JSON.parse(text),
    });
    const answer = answers[sent.length - 1];
    if (answer === undefined) {
      throw new Error("The test gave no answer for this request");
    }

    return answer;
  };

  return { send, sent };
}

const json = (status: number, body: unknown) => Response.json(body, { status });
const noContent = () => new Response(null, { status: 204 });
const accepted = () => json(201, { legalDocumentAcceptanceId: "a1" });

const ACCEPTANCE = {
  path: "/api/users/me/legal-document-acceptances",
  body: {
    legalDocumentId: "terms-of-service",
    version: currentVersion("terms-of-service").version,
  },
};

describe("storySteps", () => {
  it("starts a story, accepting the terms first and sending the name only when given, and returns its ID", async () => {
    const { send, sent } = recording(
      accepted(),
      json(201, { storyId: "abc12" }),
      accepted(),
      json(201, { storyId: "abc13" }),
    );
    const steps = storySteps({ origin: "http://example.test", send });

    expect(await steps.start("Once.", "Ana")).toBe("abc12");
    expect(await steps.start("Twice.")).toBe("abc13");

    const copyrightTermsVersion = currentVersion(COPYRIGHT_TERMS_ID).version;
    expect(sent.map(({ path, body }) => ({ path, body }))).toEqual([
      ACCEPTANCE,
      {
        path: "/api/stories",
        body: { copyrightTermsVersion, displayName: "Ana", opening: "Once." },
      },
      ACCEPTANCE,
      { path: "/api/stories", body: { copyrightTermsVersion, opening: "Twice." } },
    ]);
    expect(sent.every(({ contentType }) => contentType === "application/json")).toBe(true);
  });

  it("joins a story, sending the name only when given, and returns the participant's ID", async () => {
    const { send, sent } = recording(
      accepted(),
      json(201, { participantId: "p2" }),
      accepted(),
      json(201, { participantId: "p3" }),
    );
    const steps = storySteps({ origin: "http://example.test", send });

    expect(await steps.join("abc12", "Ben")).toBe("p2");
    expect(await steps.join("abc12")).toBe("p3");

    const participants = "/api/stories/abc12/participants";
    const copyrightTermsVersion = currentVersion(COPYRIGHT_TERMS_ID).version;
    expect(sent.map(({ path, body }) => ({ path, body }))).toEqual([
      ACCEPTANCE,
      { path: participants, body: { copyrightTermsVersion, displayName: "Ben" } },
      ACCEPTANCE,
      { path: participants, body: { copyrightTermsVersion } },
    ]);
  });

  it("writes at the turn version the story shows, as a continuation unless told otherwise", async () => {
    const { send, sent } = recording(
      json(200, VIEW),
      json(201, { passageId: "x1" }),
      json(200, VIEW),
      json(201, { passageId: "x2" }),
    );
    const steps = storySteps({ origin: "http://example.test", send });

    expect(await steps.write("abc12", "Next.")).toBe("x1");
    expect(await steps.write("abc12", "Then.", true)).toBe("x2");

    expect(sent.map(({ method, path, body }) => ({ method, path, body }))).toEqual([
      { method: "GET", path: "/api/stories/abc12", body: undefined },
      {
        method: "POST",
        path: "/api/stories/abc12/passages",
        body: { text: "Next.", turnVersion: 7, startsParagraph: false },
      },
      { method: "GET", path: "/api/stories/abc12", body: undefined },
      {
        method: "POST",
        path: "/api/stories/abc12/passages",
        body: { text: "Then.", turnVersion: 7, startsParagraph: true },
      },
    ]);
  });

  it("skips at the turn version the story shows, and leaves with an empty body", async () => {
    const { send, sent } = recording(json(200, VIEW), noContent(), noContent());
    const steps = storySteps({ origin: "http://example.test", send });

    await steps.skip("abc12");
    await steps.leave("abc12");

    expect(sent.slice(1).map(({ path, body }) => ({ path, body }))).toEqual([
      { path: "/api/stories/abc12/skip", body: { turnVersion: 7 } },
      { path: "/api/stories/abc12/leave", body: {} },
    ]);
  });

  it("reads a story as the schema parses it", async () => {
    const { send } = recording(json(200, VIEW));

    const view = await storySteps({ origin: "http://example.test", send }).read("abc12");

    expect(view.turn.version).toBe(7);
  });

  it("throws with the route, both statuses and the body when the server answers another status", async () => {
    const { send } = recording(accepted(), json(409, { error: "name_taken" }));

    await expect(
      storySteps({ origin: "http://example.test", send }).join("abc12", "Ben"),
    ).rejects.toThrow(
      'POST /api/stories/abc12/participants answered 409, expected 201: {"error":"name_taken"}',
    );
  });

  it("throws when an answer does not match its schema", async () => {
    const { send } = recording(accepted(), json(201, { storyId: "" }));

    await expect(
      storySteps({ origin: "http://example.test", send }).start("Once."),
    ).rejects.toThrow("storyId");
  });

  it("throws when a step that answers no content gets content", async () => {
    const { send } = recording(json(200, VIEW), json(200, { ok: true }));

    await expect(storySteps({ origin: "http://example.test", send }).skip("abc12")).rejects.toThrow(
      "answered 200, expected 204",
    );
  });
});
