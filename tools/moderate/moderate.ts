#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

import { PORTS_FILE } from "../dev/devPorts.ts";
import { moderate } from "./run.ts";

/** `pnpm moderate`: acts on reports in one environment (docs/deployment.md, "Moderation"). */
const TIMEOUT_MS = 60_000;

process.exitCode = await moderate(process.argv.slice(2), {
  env: process.env,
  readPorts: () => {
    try {
      return readFileSync(PORTS_FILE, "utf8");
    } catch {
      return null;
    }
  },
  send: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }),
  ask: async (question) => {
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return await prompt.question(question);
    } finally {
      prompt.close();
    }
  },
  log: (line) => {
    console.log(line);
  },
});
