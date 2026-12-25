import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { COPYRIGHT_TERMS_ID, currentVersion } from "../../src/shared/legalDocuments.ts";
import { buildMaestroScripts } from "./maestroScripts.ts";

// Maestro's engine is not a browser and not Node: it has a synchronous `http` object, `output`
// and the flow's values as globals, and no `fetch`, `Request` or `Response`. A `vm` context holds
// only the language's own globals, so a bundle that runs in one needs nothing else from Node. This
// stands in for a simulator run, which `pnpm maestro` makes by hand.

interface Sent {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string | undefined;
}

interface Answer {
  status: number;
  body: string;
}

const STORY_VIEW = JSON.stringify({
  passages: [],
  participants: [],
  turn: { holderId: "p1", endsAt: 5, version: 9 },
  me: "p1",
});
const DEVICE_TOKEN = "d".repeat(64);
const ACCEPTED = { status: 201, body: '{"legalDocumentAcceptanceId":"a1"}' };
const COPYRIGHT_TERMS_VERSION = currentVersion(COPYRIGHT_TERMS_ID).version;
const ACCEPTANCE = {
  method: "POST",
  path: "/api/users/me/legal-document-acceptances",
  body: JSON.stringify({
    legalDocumentId: "terms-of-service",
    version: currentVersion("terms-of-service").version,
  }),
};

let outdir = "";

beforeAll(() => {
  outdir = mkdtempSync(join(tmpdir(), "maestro-scripts-"));
  mkdirSync(outdir, { recursive: true });
  buildMaestroScripts(outdir);
});

afterAll(() => {
  rmSync(outdir, { recursive: true, force: true });
});

async function runScript(
  name: string,
  env: Record<string, string>,
  answers: Answer[] = [],
): Promise<{ output: Record<string, string>; sent: Sent[]; logs: string[]; globals: string[] }> {
  const sent: Sent[] = [];
  const logs: string[] = [];
  const output: Record<string, string> = {};
  const remaining = [...answers];
  const sandbox = {
    ...env,
    output,
    console: { log: (message: string) => logs.push(message) },
    http: {
      request: (
        url: string,
        options: { method: string; headers: Record<string, string>; body?: string },
      ) => {
        sent.push({
          method: options.method,
          path: url.replace("http://worker.test", ""),
          headers: options.headers,
          body: options.body,
        });
        const answer = remaining.shift() ?? { status: 500, body: "no answer in the test" };

        return { ok: answer.status < 300, ...answer };
      },
    },
  };
  const context = createContext(sandbox);
  const globals = ["fetch", "Request", "Response", "URL", "require", "process"].filter(
    (global) => runInContext(`typeof ${global}`, context) !== "undefined",
  );

  runInContext(readFileSync(join(outdir, `${name}.js`), "utf8"), context);
  // The steps are promises, and Maestro's engine settles them once the script has returned.
  await new Promise((resolve) => setImmediate(resolve));

  return { output, sent, logs, globals };
}

const SECOND_WRITER = {
  API_ORIGIN: "http://worker.test",
  API_LEVEL: "5",
  DEVICE_TOKEN,
};

describe("the Maestro scripts", () => {
  it("make a writer's device token and a name that fits the limit", async () => {
    const { output, globals } = await runScript("new-writer", { WHO: "bea", BASE: "Bea" });

    expect(globals).toEqual([]);
    expect(output["beaToken"]).toMatch(/^[0-9a-f]{64}$/);
    expect(output["beaName"]).toMatch(/^Bea[0-9a-z]+$/);
    expect(output["beaName"]?.length).toBeLessThanOrEqual(40);
  });

  it("do not need a global Node or the browser has, or a Node built-in", () => {
    for (const name of ["new-writer", "second-writer"]) {
      expect(readFileSync(join(outdir, `${name}.js`), "utf8")).not.toMatch(/node:|require\(/);
    }
  });

  it("start a story as the writer, sending the device token and API level", async () => {
    const { output, sent, globals } = await runScript(
      "second-writer",
      { ...SECOND_WRITER, ACTION: "start", NAME: "Bea", TEXT: "Once." },
      [ACCEPTED, { status: 201, body: '{"storyId":"abc12"}' }],
    );

    expect(globals).toEqual([]);
    expect(output["startedStoryId"]).toBe("abc12");
    expect(output["secondWriterError"]).toBe("");
    expect(sent).toMatchObject([ACCEPTANCE, { path: "/api/stories" }]);
    expect(sent.slice(1)).toEqual([
      {
        method: "POST",
        path: "/api/stories",
        headers: {
          "Content-Type": "application/json",
          "X-Device-Token": DEVICE_TOKEN,
          "X-Api-Level": "5",
        },
        body: JSON.stringify({
          copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
          displayName: "Bea",
          opening: "Once.",
        }),
      },
    ]);
  });

  it("join, write, skip and leave a story", async () => {
    const view = { status: 200, body: STORY_VIEW };
    const steps: [string, Answer[]][] = [
      ["join", [ACCEPTED, { status: 201, body: '{"participantId":"p2"}' }]],
      ["write", [view, { status: 201, body: '{"passageId":"x1"}' }]],
      ["skip", [view, { status: 204, body: "" }]],
      ["leave", [{ status: 204, body: "" }]],
    ];
    const sent: Sent[] = [];
    for (const [action, answers] of steps) {
      const result = await runScript(
        "second-writer",
        { ...SECOND_WRITER, ACTION: action, STORY_ID: "abc12", NAME: "Bea", TEXT: "Next." },
        answers,
      );
      expect(result.output["secondWriterError"]).toBe("");
      sent.push(...result.sent);
    }

    expect(sent.map(({ method, path, body }) => ({ method, path, body }))).toEqual([
      ACCEPTANCE,
      {
        method: "POST",
        path: "/api/stories/abc12/participants",
        body: JSON.stringify({
          copyrightTermsVersion: COPYRIGHT_TERMS_VERSION,
          displayName: "Bea",
        }),
      },
      { method: "GET", path: "/api/stories/abc12", body: undefined },
      {
        method: "POST",
        path: "/api/stories/abc12/passages",
        body: '{"text":"Next.","turnVersion":9,"startsParagraph":false}',
      },
      { method: "GET", path: "/api/stories/abc12", body: undefined },
      { method: "POST", path: "/api/stories/abc12/skip", body: '{"turnVersion":9}' },
      { method: "POST", path: "/api/stories/abc12/leave", body: "{}" },
    ]);
  });

  it("report a refused step in output, for the flow to assert on", async () => {
    const { output, logs } = await runScript(
      "second-writer",
      { ...SECOND_WRITER, ACTION: "join", STORY_ID: "abc12", NAME: "Bea" },
      [ACCEPTED, { status: 409, body: '{"error":"name_taken"}' }],
    );

    const message =
      'POST /api/stories/abc12/participants answered 409, expected 201: {"error":"name_taken"}';
    expect(output["secondWriterError"]).toBe(message);
    expect(logs).toEqual([`second writer failed: ${message}`]);
  });

  it("report an unknown action", async () => {
    const { output } = await runScript("second-writer", { ...SECOND_WRITER, ACTION: "bogus" });

    expect(output["secondWriterError"]).toBe("Unknown ACTION bogus");
  });
});
