import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const WORKER_DIR = path.join(import.meta.dirname, "../../src/worker");

const COMMENTS = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gmu;
const STRINGS = /`[^`]*`|"(?:[^"\\\n]|\\.)*"/gu;
const QUERY_OVER_PASSAGES = /^(?=[\s\S]*\b(?:SELECT|RETURNING)\b)(?=[\s\S]*\bpassages\b)/iu;
// An insert's column list names the column without reading it, and `readerText` leaves a removed
// passage's text blank.
const NO_RAW_READ =
  /INSERT INTO passages \([^)]*\)|\$\{readerText\([^)]*\)\}(?:\s+AS\s+text\b)?/giu;
// The column by name, or as one of every column.
const RAW_READ = /\btext\b|(?:\bSELECT\s+|,\s*|\b\w+\.)\*/giu;

/** How often the queries in a source file read a passage's text as stored. */
function rawReads(source: string): number {
  return (source.replaceAll(COMMENTS, "").match(STRINGS) ?? [])
    .filter((literal) => QUERY_OVER_PASSAGES.test(literal))
    .reduce(
      (reads, query) => reads + (query.replaceAll(NO_RAW_READ, "").match(RAW_READ)?.length ?? 0),
      0,
    );
}

/** The Worker file of each such read. */
function rawReadsInWorker(): string[] {
  return readdirSync(WORKER_DIR, { recursive: true, encoding: "utf8" })
    .filter(
      (file) => file.endsWith(".ts") && !file.includes(".test.") && !file.startsWith("testing"),
    )
    .flatMap((file) =>
      Array.from<string>({
        length: rawReads(readFileSync(path.join(WORKER_DIR, file), "utf8")),
      }).fill(file),
    );
}

const literal = (query: string) => `db.prepare(\`${query}\`);`;

// A removed passage's text must reach no reader. storyRepo.ts reads it through `readerText`;
// only the owner's reports read it as stored.
describe("a removed passage's text", () => {
  it("is read as stored once, by the reports", () => {
    expect(rawReadsInWorker()).toEqual([path.join("db", "reportRepo.ts")]);
  });

  it.each([
    "SELECT text FROM passages",
    "select p.text, p.seq from passages p",
    "SELECT * FROM passages",
    "SELECT p.* FROM passages p",
    "SELECT SUBSTR(text, 1, 80) FROM passages",
    "SELECT DISTINCT text FROM passages",
    "SELECT COALESCE(p.text, '') FROM passages p",
    "SELECT group_concat(text, ' ') FROM passages",
    "SELECT CASE WHEN p.seq = 1 THEN p.text END FROM passages p",
    "SELECT r.id, p.text FROM reports r JOIN passages p ON p.id = r.passage_id",
    "UPDATE passages SET seq = 1 RETURNING text",
    'SELECT ${readerText("p")} AS text, p.text FROM passages p',
  ])("would notice %s", (query) => {
    expect(rawReads(literal(query))).toBe(1);
  });

  it("counts a second read in a file that may have one", () => {
    const source = [
      literal("SELECT p.text FROM passages p"),
      literal("SELECT text FROM passages WHERE id = ?"),
    ].join("\n");

    expect(rawReads(source)).toBe(2);
  });

  it.each([
    "SELECT COUNT(*) FROM passages",
    "INSERT INTO passages (id, text) SELECT ?, ? WHERE 1",
    'SELECT ${readerText("p")} AS text FROM passages p',
    "SELECT text FROM suggestions",
  ])("leaves alone %s", (query) => {
    expect(rawReads(literal(query))).toBe(0);
  });
});
