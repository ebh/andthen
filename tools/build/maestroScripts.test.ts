import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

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
});
