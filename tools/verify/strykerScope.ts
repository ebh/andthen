import { matchesGlob } from "node:path";

export type FileChange =
  | { status: "A" | "M" | "D"; path: string }
  | { status: "R"; path: string; from: string };

export type ScopeInput = {
  changes: FileChange[];
  /** The `mutate` array of `stryker.config.json`: includes, then `!` exclusions. */
  mutate: string[];
  /** The `plugins` array of `stryker.config.json`. Entries starting with `./` are repo files. */
  plugins: string[];
  /** `dependencies` and `devDependencies` of `package.json` merged, at the merge base. */
  baseDependencies: Record<string, string>;
  /** The same, now. */
  currentDependencies: Record<string, string>;
  /** Whether a repo-relative path exists now. */
  exists: (path: string) => boolean;
  /**
   * For a modified or renamed file: whether the new text differs from the old only in the module
   * names of its imports and re-exports. A mistake here lets unmutated code through.
   */
  changesOnlyImportSpecifiers: (change: FileChange) => boolean;
};

export type Scope =
  | { kind: "skip" }
  | { kind: "full"; reason: string }
  | { kind: "files"; files: string[] };

export type RunScope = Exclude<Scope, { kind: "skip" }>;

/**
 * Decides what Stryker must mutate for a branch: the whole project when the mutation setup itself
 * changed, otherwise the in-scope source files the branch changes or whose tests it changes.
 */
export function strykerScope(input: ScopeInput): Scope {
  const fullReason = findFullRunReason(input);
  if (fullReason !== undefined) {
    return { kind: "full", reason: fullReason };
  }

  const files = sourceFilesToMutate(input);
  if (files.length === 0) {
    return { kind: "skip" };
  }

  return { kind: "files", files };
}

/**
 * The arguments after `pnpm` for a run. A scoped run writes to a fresh incremental file: Stryker
 * has no flag to turn incremental mode off, and the shared file would fold cached results for
 * files outside the scope into the score the 80% gate reads.
 */
export function strykerArguments(scope: RunScope, scopedIncrementalFile: string): string[] {
  if (scope.kind === "full") {
    return ["stryker"];
  }

  return ["stryker", "--mutate", scope.files.join(","), "--incrementalFile", scopedIncrementalFile];
}

function findFullRunReason(input: ScopeInput): string | undefined {
  for (const change of input.changes) {
    const paths = change.status === "R" ? [change.path, change.from] : [change.path];
    const path = paths.find(
      (candidate) =>
        candidate === "stryker.config.json" ||
        isRootVitestConfig(candidate) ||
        isLocalPlugin(candidate, input),
    );
    if (path !== undefined) {
      return `${path} changed`;
    }
  }

  const names = new Set([
    ...Object.keys(input.baseDependencies),
    ...Object.keys(input.currentDependencies),
  ]);
  for (const name of [...names].toSorted()) {
    if (
      isMutationToolchain(name) &&
      input.baseDependencies[name] !== input.currentDependencies[name]
    ) {
      return `the version of ${name} changed`;
    }
  }

  return undefined;
}

function isRootVitestConfig(path: string): boolean {
  return /^vitest[^/]*\.ts$/.test(path);
}

function isLocalPlugin(path: string, input: ScopeInput): boolean {
  return input.plugins.some((plugin) => plugin.startsWith("./") && plugin.slice(2) === path);
}

function isMutationToolchain(name: string): boolean {
  return name === "vitest" || name.startsWith("@vitest/") || name.startsWith("@stryker-mutator/");
}

function sourceFilesToMutate(input: ScopeInput): string[] {
  const candidates: string[] = [];

  for (const change of input.changes) {
    if (isMoveOrEditOfSpecifiersOnly(change, input)) {
      continue;
    }

    const { status, path } = change;
    const testPaths = [path, ...(status === "R" ? [change.from] : [])].filter(isTestFile);
    for (const testPath of testPaths) {
      const sibling = siblingSource(testPath, input.exists);
      if (sibling !== undefined) {
        candidates.push(sibling);
      }
    }
    if (!isTestFile(path) && status !== "D") {
      candidates.push(path);
    }
  }

  const inScope = candidates.filter((path) => isMutated(path, input.mutate));

  return [...new Set(inScope)].toSorted();
}

function isMoveOrEditOfSpecifiersOnly(change: FileChange, input: ScopeInput): boolean {
  if (change.status === "A" || change.status === "D") {
    return false;
  }
  if (!isTestFile(change.path) && !isMutated(change.path, input.mutate)) {
    return false;
  }
  if (change.status === "R" && !isMutated(change.from, input.mutate) && !isTestFile(change.from)) {
    return false;
  }

  return input.changesOnlyImportSpecifiers(change);
}

function isTestFile(path: string): boolean {
  return path.endsWith(".test.ts") || path.endsWith(".test.tsx");
}

/** `src/a/foo.integration.test.ts` tests `src/a/foo.ts`, or `foo.tsx` when there is no `.ts`. */
function siblingSource(testPath: string, exists: (path: string) => boolean): string | undefined {
  const slash = testPath.lastIndexOf("/");
  const dir = slash === -1 ? "" : testPath.slice(0, slash + 1);
  const base = testPath.slice(slash + 1).split(".")[0] ?? "";

  return [`${dir}${base}.ts`, `${dir}${base}.tsx`].find((candidate) => exists(candidate));
}

function isMutated(path: string, mutate: string[]): boolean {
  const includes = mutate.filter((pattern) => !pattern.startsWith("!"));
  const excludes = mutate.filter((pattern) => pattern.startsWith("!")).map((p) => p.slice(1));

  return (
    includes.some((pattern) => matchesGlob(path, pattern)) &&
    !excludes.some((pattern) => matchesGlob(path, pattern))
  );
}
