import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { countFlattenedAsChild } from "./flattenedAsChild.ts";
import { clearGitEnvironment } from "./testGitRepo.ts";

const topLevel = join(dirname(fileURLToPath(import.meta.url)), "../..");

/** What the repo's Metro config gives a release build of the store app. */
const metroConfigSchema = z.object({
  transformer: z.object({
    babelTransformerPath: z.string(),
    getTransformOptions: z.function({ input: z.tuple([]).rest(z.unknown()), output: z.unknown() }),
  }),
});

const transformerSchema = z.object({
  transform: z.function({
    input: z.tuple([z.unknown()]),
    output: z.promise(z.object({ ast: z.unknown() })),
  }),
});

const PLAN_TIMEOUT_MS = 120_000;

let flattened: Record<string, number> = {};

beforeAll(async () => {
  const files = storeAppFilesWithAsChild();
  const imported: unknown = await import("../../metro.config.ts");
  const { transformer } = z.object({ default: metroConfigSchema }).parse(imported).default;
  // The compiler plans every file here, then the transformer applies the plan file by file.
  await transformer.getTransformOptions(
    files.map((file) => join(topLevel, file)),
    { dev: false, hot: false, platform: "ios" },
    () => Promise.resolve([]),
  );
  const { transform } = transformerSchema.parse(
    createRequire(import.meta.url)(transformer.babelTransformerPath),
  );
  const compiled = await Promise.all(
    files.map(async (file) => {
      const { ast } = await transform({
        filename: file,
        src: readFileSync(join(topLevel, file), "utf8"),
        plugins: [],
        options: { platform: "ios", dev: false, hot: false, projectRoot: topLevel },
      });

      return { file, ast };
    }),
  );
  flattened = Object.fromEntries(
    compiled
      .map(({ file, ast }) => [file, countFlattenedAsChild(ast)] as const)
      .filter(([, count]) => count > 0),
  );
}, PLAN_TIMEOUT_MS);

describe("the store app's release build", () => {
  // Pins that a press reaches every `asChild` child in the bundle people install. Tamagui's compiler
  // is off in development and in the component tests, so without this a list row that opens nothing
  // passes every other check. A `Button`, an `Anchor` or a React Native `Pressable` is never flattened.
  // Question.tsx is the exception: its trigger is an empty view that nobody can tap, because the
  // question opens through `open`. Finding it also shows that the compiler ran.
  it("flattens no asChild child that takes a press", () => {
    expect(flattened).toEqual({ "src/ui/shell/Question.tsx": 1 });
  });
});

/** The files with an `asChild` that iOS loads: a `.native.tsx` file stands in for its web twin. */
function storeAppFilesWithAsChild(): string[] {
  clearGitEnvironment();
  const files = execFileSync("git", ["ls-files", "-z", "src/**/*.tsx"], {
    cwd: topLevel,
    encoding: "utf8",
  }).split("\0");
  const all = new Set(files);

  return files
    .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"))
    .filter((file) => !all.has(file.replace(/\.tsx$/, ".native.tsx")))
    .filter((file) => readFileSync(join(topLevel, file), "utf8").includes("asChild"));
}
