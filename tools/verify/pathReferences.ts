import { matchesGlob } from "node:path";
import { dirname, join, normalize } from "node:path/posix";
import { z } from "zod";

/** An entry ending in `/` matches by prefix, one ending in `*` by its start; any other entry matches exactly. */
export const ALLOWED_PATHS: ReadonlyArray<{ path: string; reason: string }> = [
  {
    path: "e2e/store-app/scripts/",
    reason:
      "The Maestro scripts, bundled by `pnpm maestro` from `e2e/store-app/entries/`; ignored by git.",
  },
  { path: "dist/", reason: "The web build output, made by `pnpm build`." },
  { path: "reports/", reason: "Mutation and incremental reports, written by Stryker runs." },
  { path: ".wrangler/", reason: "Wrangler's local state, made by `pnpm dev`." },
  { path: ".local/", reason: "Per-worktree dev state (ports and local D1), made by `pnpm dev`." },
  { path: ".expo/", reason: "Expo's local cache." },
  { path: ".tamagui/", reason: "Tamagui's build cache." },
  { path: ".stryker-tmp/", reason: "Stryker's sandbox copy of the project." },
  { path: "test-results/", reason: "Playwright's failure artefacts." },
  { path: "playwright-report/", reason: "Playwright's HTML report." },
  { path: "node_modules/", reason: "Installed packages." },
  {
    path: "assets/generated/",
    reason: "Icons made by `pnpm install` from `assets/brand/`; ignored by git.",
  },
  {
    path: "tamagui.generated.css",
    reason: "Made by `tools/build/ensureGeneratedCss.ts`; ignored by git.",
  },
  { path: ".dev.vars", reason: "Local secrets for `pnpm dev`; ignored by git." },
  { path: "CLAUDE.local.md", reason: "The owner's private notes; not tracked." },
  { path: "public/icon*", reason: "Icons made by `pnpm install`; ignored by git." },
  { path: "public/favicon.ico", reason: "Made by `pnpm install`; ignored by git." },
  { path: "public/apple-touch-icon.png", reason: "Made by `pnpm install`; ignored by git." },
  { path: "public/link-card.png", reason: "Made by `pnpm install`; ignored by git." },
  { path: "src/entry", reason: "`main` in package.json: Metro resolves the file extension." },
  { path: "assets/fonts", reason: "Where a custom font will go; documented before it exists." },
  { path: "assets/store", reason: "Where store listing art will go; documented before it exists." },
  { path: "tools", reason: "The name of the Vitest project that runs the tests in tools/." },
];

/**
 * A path is recognised only by its first segment. Keep a folder here after it moves, so a doc that
 * still names it counts as a path and fails. Root entries that exist are added at run time.
 */
export const KNOWN_ROOT_ENTRIES = [
  ".claude",
  ".github",
  "assets",
  "docs",
  "e2e",
  "legal",
  "maestro",
  "migrations",
  "public",
  "scripts",
  "src",
  "test",
  "tools",
  "app.config.ts",
  "app.json",
  "eas.json",
  "eslint.config.ts",
  "fingerprint.config.cjs",
  "metro.config.ts",
  "package.json",
  "pnpm-workspace.yaml",
  "stryker.config.json",
  "tamagui.build.ts",
  "tamagui.config.ts",
  "vitest.config.ts",
  "wrangler.jsonc",
  "worker-configuration.d.ts",
  "tsconfig.json",
  "tsconfig.app.json",
  "tsconfig.base.json",
  "tsconfig.e2e.json",
  "tsconfig.node.json",
  "tsconfig.serviceWorker.json",
  "tsconfig.test.json",
  "tsconfig.worker.json",
  "README.md",
  "CLAUDE.md",
  ".oxlintrc.json",
  ".oxfmtrc.json",
];

export type PathReference = { source: string; value: string };

export function rootNamesOf(trackedFiles: readonly string[]): Set<string> {
  const names = new Set(KNOWN_ROOT_ENTRIES);
  for (const file of trackedFiles) {
    names.add(file.split("/")[0] ?? file);
  }

  return names;
}

/**
 * Only a word whose first segment is a root entry counts, so URLs, packages, `<placeholders>`,
 * flags and identifiers are skipped.
 */
export function pathOfWord(word: string, rootNames: ReadonlySet<string>): string | undefined {
  const assigned = /^-{0,2}[A-Za-z_][\w-]*=(.+)$/.exec(word)?.[1];
  if (assigned !== undefined) {
    return pathOfWord(assigned, rootNames);
  }

  let value = word.replace(/^[`'"(!]+/, "").replace(/[`'",;:).]+$/, "");
  value = value.replace(/^\.\//, "");
  value = value.replace(/:\d+(?:-\d+)?$/, "").replace(/#.*$/, "");
  if (value === "" || /[\s<>$=@~]|:\/\/|\.\.\.|…/.test(word) || value.startsWith("/")) {
    return undefined;
  }
  if (value.endsWith("/") && value.length > 1) {
    value = value.slice(0, -1);
  }

  const first = value.split("/")[0] ?? "";

  return rootNames.has(first) ? value : undefined;
}

/**
 * In prose and package scripts a bare word such as `test` is a command, not the folder, so there a
 * word counts only when it has a slash or an extension.
 */
export function pathOfProseWord(word: string, rootNames: ReadonlySet<string>): string | undefined {
  return /\/|\.\w/.test(word) ? pathOfWord(word, rootNames) : undefined;
}

function isGlob(value: string): boolean {
  return /[*?{}[\]]/.test(value);
}

export function isAllowed(value: string): boolean {
  return ALLOWED_PATHS.some(({ path }) => {
    if (path.endsWith("/")) {
      return value === path.slice(0, -1) || value.startsWith(path);
    }

    return path.endsWith("*") ? value.startsWith(path.slice(0, -1)) : value === path;
  });
}

function matchesTrackedFileOrFolder(value: string, files: readonly string[]): boolean {
  if (isGlob(value)) {
    return files.some((file) => matchesGlob(file, value) || matchesGlob(file, `${value}/**`));
  }

  return files.some((file) => file === value || file.startsWith(`${value}/`));
}

export function findDeadReferences(
  references: readonly PathReference[],
  files: readonly string[],
): PathReference[] {
  return references.filter(
    ({ value }) => !isAllowed(value) && !matchesTrackedFileOrFolder(value, files),
  );
}

export function markdownCodeWords(markdown: string): string[] {
  const words: string[] = [];
  let inFence = false;

  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
    } else if (inFence) {
      words.push(...splitWords(line));
    } else {
      for (const match of line.matchAll(/`([^`]+)`/g)) {
        words.push(...splitWords(match[1] ?? ""));
      }
    }
  }

  return words;
}

/** Link targets, as repo paths, of the Markdown links that point inside the repo. */
export function markdownLinkTargets(markdown: string, sourcePath: string): string[] {
  const targets: string[] = [];
  let inFence = false;

  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      continue;
    }
    for (const match of line.replace(/`[^`]*`/g, "").matchAll(LINK_TARGET)) {
      const target = repoPathOfLink(match[1] ?? "", sourcePath);
      if (target !== undefined) {
        targets.push(target);
      }
    }
  }

  return targets;
}

const LINK_TARGET = /\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;

function repoPathOfLink(rawTarget: string, sourcePath: string): string | undefined {
  const target = rawTarget.replace(/^<|>$/g, "").replace(/[#?].*$/, "");
  if (target === "" || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(target)) {
    return undefined;
  }

  const resolved = target.startsWith("/")
    ? normalize(target.slice(1))
    : normalize(join(dirname(sourcePath), target));

  return resolved.startsWith("..") || resolved === "." ? undefined : resolved;
}

export function frontmatterPaths(markdown: string): string[] {
  const front = /^---\n([\s\S]*?)\n---/.exec(markdown)?.[1];
  if (front === undefined) {
    return [];
  }

  return yamlListUnder(front.split("\n"), "paths");
}

export function workflowPaths(workflow: string): string[] {
  const lines = workflow.split("\n");
  const filters = [...yamlListUnder(lines, "paths"), ...yamlListUnder(lines, "paths-ignore")];
  const commands = [...workflow.matchAll(/\bnode\s+(\S+)/g)].map((match) => match[1] ?? "");

  return [...filters, ...commands];
}

function yamlListUnder(lines: readonly string[], key: string): string[] {
  const items: string[] = [];
  let keyIndent: number | undefined;

  for (const line of lines) {
    const indent = line.length - line.trimStart().length;
    if (new RegExp(`^\\s*${key}:\\s*$`).test(line)) {
      keyIndent = indent;
    } else if (keyIndent !== undefined) {
      const item = /^\s*-\s+(.+?)\s*$/.exec(line)?.[1];
      if (item !== undefined && indent >= keyIndent) {
        items.push(item.replace(/^(["'])(.*)\1$/, "$2"));
      } else if (line.trim() !== "" && !line.trim().startsWith("#")) {
        keyIndent = undefined;
      }
    }
  }

  return items;
}

const SettingsSchema = z.object({
  hooks: z
    .record(
      z.string(),
      z.array(z.object({ hooks: z.array(z.object({ command: z.string().optional() })) })),
    )
    .default({}),
});

export function hookCommandPaths(settingsJson: string): string[] {
  const settings = SettingsSchema.parse(JSON.parse(settingsJson));
  const paths: string[] = [];

  for (const groups of Object.values(settings.hooks)) {
    for (const group of groups) {
      for (const { command = "" } of group.hooks) {
        for (const match of command.matchAll(/show-toplevel\)\/([^\s"']+)/g)) {
          paths.push(match[1] ?? "");
        }
        for (const match of command.matchAll(/\bnode\s+"?([^\s"$]+)/g)) {
          paths.push(match[1] ?? "");
        }
      }
    }
  }

  return paths;
}

const PackageScriptsSchema = z.object({ scripts: z.record(z.string(), z.string()).default({}) });

export function packageScriptWords(packageJson: string): string[] {
  const { scripts } = PackageScriptsSchema.parse(JSON.parse(packageJson));

  return Object.values(scripts).flatMap(splitWords);
}

const StrykerSchema = z.object({
  vitest: z.object({ configFile: z.string().optional() }).optional(),
  plugins: z.array(z.string()).default([]),
  mutate: z.array(z.string()).default([]),
});

export function strykerPaths(configJson: string): string[] {
  const { plugins, mutate, vitest } = StrykerSchema.parse(JSON.parse(configJson));
  const configFile = vitest?.configFile === undefined ? [] : [vitest.configFile];

  return [...plugins.filter((plugin) => plugin.startsWith("./")), ...configFile, ...mutate];
}

/** Skips whole-line `//` comments only; a string after code on the same line is still returned. */
export function quotedStrings(text: string): string[] {
  const code = text
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");

  return [...code.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'/g)].map(
    (match) => match[1] ?? match[2] ?? "",
  );
}

function splitWords(text: string): string[] {
  return text.split(/\s+/).filter((word) => word !== "");
}
