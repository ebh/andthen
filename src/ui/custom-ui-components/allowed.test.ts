import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { z } from "zod";

// A custom UI component is one we write because no stock component (Tamagui, @expo/ui, React
// Native) can do the job, so each file in this folder is listed in allowed.json with its reason.
const folder = dirname(fileURLToPath(import.meta.url));

const allowedSchema = z.object({
  components: z.array(z.object({ file: z.string(), why: z.string() })),
});

const allowed = allowedSchema.parse(JSON.parse(readFileSync(join(folder, "allowed.json"), "utf8")));
const componentFiles = new Set(
  readdirSync(folder, { recursive: true, encoding: "utf8" }).filter(
    (file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file),
  ),
);

describe("custom UI components", () => {
  it("lists every component file in allowed.json", () => {
    const listed = new Set(allowed.components.map((entry) => entry.file));

    expect(
      [...componentFiles].filter((file) => !listed.has(file)),
      "A file here is a custom UI component, which is allowed only when no stock component can do the job: add it to allowed.json with the reason, or use the stock component.",
    ).toEqual([]);
  });

  it("lists each file once", () => {
    const files = allowed.components.map((entry) => entry.file);

    expect(
      files.filter((file, index) => files.indexOf(file) !== index),
      "An allowed.json file has two entries: keep one.",
    ).toEqual([]);
  });

  it("names only files that exist", () => {
    expect(
      allowed.components.map((entry) => entry.file).filter((file) => !componentFiles.has(file)),
      "An allowed.json entry names a file that is not in this folder: remove the entry.",
    ).toEqual([]);
  });

  it("gives every entry a reason", () => {
    expect(
      allowed.components.filter((entry) => entry.why.trim() === "").map((entry) => entry.file),
      "An allowed.json entry needs a reason: say what the stock components cannot do.",
    ).toEqual([]);
  });
});
