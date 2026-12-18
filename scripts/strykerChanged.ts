#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";

import {
  DEFAULT_BASE_REF,
  gatherScopeInput,
  isTreeClean,
  mergeBase,
  topLevelOf,
} from "./branchChanges.ts";
import { patchId, whyNoRecord, writePassRecord } from "./mutationPassRecord.ts";
import { strykerArguments, strykerScope } from "./strykerScope.ts";

// `pnpm stryker:changed` runs Stryker on the source files this branch changes, or on everything
// when the mutation setup changed (the scope rules are in `strykerScope.ts`). After a pass on a
// clean tree that did not change during the run, it records the branch's patch-id, which the PR
// hook checks. The record names the base, and the hook accepts it only for a PR that targets that
// base, so a stacked branch needs `--base origin/<parent>`.
const baseRef = parseBaseRef(process.argv.slice(2));
const topLevel = topLevelOf(process.cwd());
const base = mergeBase(topLevel, baseRef);
const startedClean = isTreeClean(topLevel);
if (!startedClean) {
  console.log(
    "Working tree has uncommitted changes: this run will not record a pass, because the PR hook checks the committed branch. Commit first to record one.",
  );
}

const scope = strykerScope(gatherScopeInput(topLevel, base, { committedOnly: false }));

if (scope.kind === "skip") {
  console.log("No source file in the Stryker scope changed, so there is nothing to mutate.");
  process.exit(0);
}

if (scope.kind === "full") {
  console.log(`Full run: ${scope.reason}`);
} else {
  const { files } = scope;
  console.log(`Mutating ${String(files.length)} files:`);
  console.log(files.join("\n"));
}

const startId = patchId(topLevel, base);

// Delete the incremental file so the run starts cold.
const scopedIncrementalFile = join(topLevel, "reports/stryker-changed-incremental.json");
rmSync(scopedIncrementalFile, { force: true });

const result = spawnSync("pnpm", strykerArguments(scope, scopedIncrementalFile), {
  cwd: topLevel,
  stdio: "inherit",
});
if (result.error !== undefined) {
  throw result.error;
}
if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const problem = whyNoRecord({
  startedClean,
  cleanNow: isTreeClean(topLevel),
  startId,
  idNow: patchId(topLevel, base),
});
if (problem === undefined) {
  writePassRecord(topLevel, { base: baseRef, patchId: startId });
  console.log("Mutation pass recorded for this branch.");
} else {
  console.log(`No pass recorded: ${problem}`);
}

function parseBaseRef(args: string[]): string {
  if (args.length === 0) {
    return DEFAULT_BASE_REF;
  }
  const [flag, ref, ...rest] = args;
  if (
    flag === "--base" &&
    ref !== undefined &&
    ref !== "" &&
    !ref.startsWith("-") &&
    rest.length === 0
  ) {
    return ref;
  }

  throw new Error("Usage: pnpm stryker:changed [--base <ref>]");
}
