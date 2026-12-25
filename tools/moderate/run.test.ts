import { describe, expect, it } from "vitest";

import type { OpenReport } from "../../src/shared/moderationApi.ts";
import { moderate, type ModerateIo } from "./run.ts";

const SECRET = "a-secret-that-is-long-enough-to-pass";
const ID = "11111111-1111-4111-8111-111111111111";

const report: OpenReport = {
  id: ID,
  reason: "other",
  createdAt: Date.UTC(2027, 0, 2),
  storyId: "abc12",
  passageId: "22222222-2222-4222-8222-222222222222",
  authorId: "33333333-3333-4333-8333-333333333333",
  reporterId: "44444444-4444-4444-8444-444444444444",
  passageCreatedAt: Date.UTC(2027, 0, 1),
  text: "Once.",
};

interface Sent {
  url: string;
  init: RequestInit;
}

interface Run {
  code: number;
  output: string;
  sent: Sent[];
  asked: string[];
}

interface Options {
  env?: Record<string, string | undefined>;
  answers?: Response[];
  typed?: string;
  ports?: string | null;
}

const PORTS = JSON.stringify({
  proxy: 5173,
  worker: 8790,
  metro: 8081,
  inspector: 9229,
  workerHttps: 8443,
});

async function run(args: string[], options: Options = {}): Promise<Run> {
  const lines: string[] = [];
  const sent: Sent[] = [];
  const asked: string[] = [];
  const answers = [...(options.answers ?? [new Response(null, { status: 204 })])];
  const io: ModerateIo = {
    env: options.env ?? { MODERATION_SECRET: SECRET },
    readPorts: () => (options.ports === undefined ? PORTS : options.ports),
    send: (url, init) => {
      sent.push({ url, init });
      const answer = answers.shift();

      return answer === undefined
        ? Promise.reject(new TypeError("offline"))
        : Promise.resolve(answer);
    },
    ask: (question) => {
      asked.push(question);

      return Promise.resolve(options.typed ?? "");
    },
    log: (line) => {
      lines.push(line);
    },
  };
  const code = await moderate(args, io);

  return { code, output: lines.join("\n"), sent, asked };
}

const page = (reports: OpenReport[], nextCursor: string | null = null) =>
  Response.json({ reports, nextCursor });

const unfinished = () => new Response(null, { status: 409 });

describe("pnpm moderate", () => {
  it.each([
    [[]],
    [["reports"]],
    [["--env", "staging", "reports"]],
    [["--env", "local"]],
    [["--env", "local", "close"]],
    [["--env", "local", "reports", ID]],
    [["--env", "local", "close", ID, "more"]],
    [["--env", "local", "destroy", ID]],
    [["--env", "local", "toString", ID]],
  ])("shows how to use it for %j, and sends nothing", async (args) => {
    const result = await run(args);

    expect(result.code).toBe(2);
    expect(result.output).toContain("Usage: pnpm moderate --env");
    expect(result.sent).toEqual([]);
  });

  it.each([
    [["--env", "local", "reports", SECRET]],
    [["--env", "local", "--secret=abc", "reports"]],
    [["--env", "local", "close", "MODERATION_SECRET=abc"]],
  ])("refuses a secret given as an argument, without repeating it: %j", async (args) => {
    const result = await run(args);

    expect(result.code).toBe(2);
    expect(result.output).toContain("Don’t pass the secret as an argument");
    expect(result.output).not.toContain(SECRET);
    expect(result.sent).toEqual([]);
  });

  it("refuses an ID that could name another path", async () => {
    const result = await run(["--env", "local", "close", "../users"]);

    expect(result.output).toContain("doesn’t look like an ID");
    expect(result.sent).toEqual([]);
  });

  it.each(["remove", "restore"])("posts to the passage for %s", async (command) => {
    const result = await run(["--env", "local", command, ID]);

    expect(result.sent[0]?.url).toBe(`http://localhost:8790/api/passages/${ID}/${command}`);
  });

  it("gives the command that suspends whoever wrote the removed passage", async () => {
    const result = await run(["--env", "local", "remove", ID], {
      answers: [Response.json({ authorId: report.authorId })],
    });

    expect(result.code).toBe(0);
    expect(result.output).toContain(
      `Done: remove ${ID}.\nAuthor ${report.authorId}. To stop them writing:\n  pnpm moderate --env local suspend ${report.authorId}`,
    );
  });

  it.each([Response.json({ authorId: "; rm -rf ~" }), new Response("<!doctype html>")])(
    "gives no command when the answer names no author of the app's own shape",
    async (answer) => {
      const result = await run(["--env", "local", "remove", ID], { answers: [answer] });

      expect(result.code).toBe(0);
      expect(result.output).toContain(`Done: remove ${ID}.`);
      expect(result.output).not.toContain("suspend");
    },
  );

  it("says how to find the ID again when there is nobody to suspend", async () => {
    const result = await run(["--env", "local", "suspend", ID], {
      answers: [new Response(null, { status: 404 })],
    });

    expect(result.output).toContain(
      "run `pnpm moderate --env local remove <passage>` again to see the current ID",
    );
  });

  it.each(["suspend", "unsuspend"])("posts to the user for %s", async (command) => {
    const result = await run(["--env", "local", command, ID]);

    expect(result.sent[0]?.url).toBe(`http://localhost:8790/api/users/${ID}/${command}`);
  });

  it("asks for the secret when none is set", async () => {
    const result = await run(["--env", "local", "reports"], { env: {} });

    expect(result.output).toBe("Set MODERATION_SECRET to the local environment’s secret.");
    expect(result.sent).toEqual([]);
  });

  it("changes something locally without asking, with the secret as a bearer token", async () => {
    const result = await run(["--env", "local", "close", ID]);

    expect(result).toMatchObject({ code: 0, asked: [] });
    expect(result.output).toBe(`Environment: local (http://localhost:8790)\nDone: close ${ID}.`);
    expect(result.sent).toEqual([
      {
        url: `http://localhost:8790/api/reports/${ID}/close`,
        init: {
          method: "POST",
          body: "{}",
          redirect: "error",
          headers: { Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json" },
        },
      },
    ]);
  });

  it.each(["", "y", "no"])("changes nothing in production when %j is typed", async (typed) => {
    const result = await run(["--env", "production", "close", ID], { typed });

    expect(result.code).toBe(1);
    expect(result.asked).toEqual([`Type yes to close ${ID} in production: `]);
    expect(result.output).toContain("Nothing was changed.");
    expect(result.sent).toEqual([]);
  });

  it("changes something in production once yes is typed", async () => {
    const result = await run(["--env", "production", "close", ID], { typed: "yes" });

    expect(result.code).toBe(0);
    expect(result.sent[0]?.url).toBe(`https://app.andthen.page/api/reports/${ID}/close`);
  });

  it("reads production's reports without asking, every page of them", async () => {
    const result = await run(["--env", "production", "reports"], {
      answers: [page([report], ID), page([{ ...report, text: "Twice." }])],
    });

    expect(result.asked).toEqual([]);
    expect(result.sent.map((request) => request.url)).toEqual([
      "https://app.andthen.page/api/reports",
      `https://app.andthen.page/api/reports?cursor=${ID}`,
    ]);
    expect(result.output).toContain("  > Once.");
    expect(result.output).toContain("  > Twice.");
  });

  it("strips what could drive the terminal from the reported text", async () => {
    const result = await run(["--env", "local", "reports"], {
      answers: [page([{ ...report, text: "a\u001B[31mb\u202Ec\nsecond" }])],
    });

    expect(result.output).toContain("  > a[31mbc\n  > second");
    expect(result.output).not.toContain("\u001B");
  });

  // Padding would otherwise wrap the terminal and start a line that looks like part of a report.
  it("keeps every line of padded text quoted and short enough not to wrap", async () => {
    const forged = `Once.${" ".repeat(300)}Report ${ID} ${"word ".repeat(30)}`;
    const result = await run(["--env", "local", "reports"], {
      answers: [page([{ ...report, text: forged }])],
    });

    const quotedLines = result.output
      .split("\n")
      .slice(result.output.split("\n").findIndex((line) => line.startsWith("  > ")));
    expect(quotedLines[0]).toContain("  > Once. Report ");
    expect(quotedLines.length).toBeGreaterThan(1);
    expect(quotedLines.filter((line) => !line.startsWith("  > ") || line.length > 44)).toEqual([]);
  });

  it("says when there is nothing to do", async () => {
    const result = await run(["--env", "local", "reports"], { answers: [page([])] });

    expect(result.output).toContain("No open reports in local.");
  });

  it.each([
    [401, "refused the secret"],
    [404, "Nothing in local has that ID"],
    [500, "local answered 500."],
  ])("explains a %i", async (status, message) => {
    const result = await run(["--env", "local", "close", ID], {
      answers: [new Response(null, { status })],
    });

    expect(result.code).toBe(1);
    expect(result.output).toContain(message);
    expect(result.output).not.toContain("Done");
  });

  it("repeats itself while some stories are left, asking once", async () => {
    const result = await run(["--env", "production", "suspend", ID], {
      typed: "yes",
      answers: [unfinished(), unfinished(), new Response(null, { status: 204 })],
    });

    expect(result).toMatchObject({ code: 0 });
    expect(result.sent).toHaveLength(3);
    expect(result.asked).toHaveLength(1);
    expect(result.output).toContain(`Done: suspend ${ID}.`);
  });

  it("gives up after so many tries and says to run it again", async () => {
    const result = await run(["--env", "local", "suspend", ID], {
      answers: Array.from({ length: 20 }, unfinished),
    });

    expect(result.code).toBe(1);
    expect(result.sent).toHaveLength(10);
    expect(result.output).toContain(
      "Not finished: some stories are left. Run the same command again.",
    );
    expect(result.output).not.toContain("Done");
  });

  it("says why a deleted author's passage can't be restored", async () => {
    const result = await run(["--env", "local", "restore", ID], {
      answers: [new Response(null, { status: 409 })],
    });

    expect(result.code).toBe(1);
    expect(result.sent).toHaveLength(1);
    expect(result.output).toContain("Its author deleted their data");
    expect(result.output).not.toContain("Run the same command again");
  });

  it("says when it can't connect", async () => {
    const result = await run(["--env", "local", "reports"], { answers: [] });

    expect(result.code).toBe(1);
    expect(result.output).toContain("Couldn’t reach http://localhost:8790. Is `pnpm dev` running?");
  });

  it("lists a suggestion's report as unverified, with its text quoted", async () => {
    const suggestion: OpenReport = {
      id: ID,
      reason: "other",
      createdAt: 0,
      storyId: "abc12",
      reporterId: "44444444-4444-4444-8444-444444444444",
      suggestionText: "a\u001B[31mb\nsecond",
    };

    const result = await run(["--env", "local", "reports"], { answers: [page([suggestion])] });

    expect(result.output).toContain(
      "  Story abc12\n  A suggestion, as the reporter’s app sent it: it can’t be verified\n  Reporter",
    );
    expect(result.output).toContain("  > a[31mb\n  > second");
    expect(result.output).not.toContain("Passage");
  });

  it("says when the answer isn't a list of reports", async () => {
    const result = await run(["--env", "local", "reports"], {
      answers: [new Response("<!doctype html>")],
    });

    expect(result.output).toContain("didn’t answer with a list of reports");
  });

  it("sends the secret to preview only over https", async () => {
    const env = { MODERATION_SECRET: SECRET };
    const missing = await run(["--env", "preview", "close", ID], { env });
    const plain = await run(["--env", "preview", "close", ID], {
      env: { ...env, MODERATION_PREVIEW_ORIGIN: "http://andthen-preview.someone.workers.dev" },
    });
    const given = await run(["--env", "preview", "close", ID], {
      env: {
        ...env,
        MODERATION_PREVIEW_ORIGIN: "https://andthen-preview.someone.workers.dev/path",
      },
    });

    expect([missing.sent, plain.sent]).toEqual([[], []]);
    expect(missing.output).toContain("Set MODERATION_PREVIEW_ORIGIN");
    expect(given.sent[0]?.url).toBe(
      `https://andthen-preview.someone.workers.dev/api/reports/${ID}/close`,
    );
  });

  // Pins that the preview variable can never send the secret to production or to a stranger.
  it.each([
    "https://app.andthen.page",
    "https://evilworkers.dev",
    "https://andthen-preview.workers.dev.evil.example",
    "https://workers.dev",
  ])("refuses %s as preview's address", async (origin) => {
    const result = await run(["--env", "preview", "close", ID], {
      env: { MODERATION_SECRET: SECRET, MODERATION_PREVIEW_ORIGIN: origin },
    });

    expect(result.sent).toEqual([]);
    expect(result.output).toContain("Set MODERATION_PREVIEW_ORIGIN");
  });

  it("asks for pnpm dev when there are no local ports", async () => {
    const result = await run(["--env", "local", "reports"], { ports: null });

    expect(result.code).toBe(2);
    expect(result.output).toContain("Start `pnpm dev`");
    expect(result.sent).toEqual([]);
  });
});
