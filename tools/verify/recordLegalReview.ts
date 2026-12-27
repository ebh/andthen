#!/usr/bin/env node
import { newTexts, recordReviewedTexts, uncommittedTexts } from "./legalReviewRecord.ts";

/**
 * `pnpm legal:reviewed <file>...`: the reviewer of a legal document or a help doc runs this when
 * the text passes. It records the committed content of each file, named from the repo root, so a
 * later edit needs a new review. The hook in `requireLegalReview.ts` reads the record.
 */
const files = process.argv.slice(2);
const uncommitted = uncommittedTexts(process.cwd());
const reviewed = newTexts(process.cwd()).filter(({ path }) => files.includes(path));
const refused = files.filter(
  (file) => uncommitted.includes(file) || !reviewed.some(({ path }) => path === file),
);

if (files.length === 0 || refused.length > 0) {
  console.error(
    `Nothing recorded. Name legal documents and help docs that this branch adds or changes, with every edit committed. Refused: ${refused.join(", ") || "no file named"}`,
  );
  process.exit(1);
}

recordReviewedTexts(process.cwd(), reviewed);
console.log(`Recorded as reviewed: ${files.join(", ")}`);
