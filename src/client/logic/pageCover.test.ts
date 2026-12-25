import { describe, expect, it } from "vitest";

import {
  NOTHING_OVER,
  coverAfterCancel,
  coverAfterReport,
  coverStillOpen,
  panelShown,
  type PageCover,
} from "./pageCover";

const details: PageCover = { type: "panel", panel: "details" };
const who: PageCover = { type: "panel", panel: "who" };
const skipTurnFive: PageCover = { type: "skip", from: "details", turnVersion: 5 };
const leave: PageCover = { type: "leave", from: "who" };
const report: PageCover = { type: "report", from: "who" };

describe("coverStillOpen", () => {
  it.each([
    { title: "a skip question while its turn runs", cover: skipTurnFive, stays: true },
    { title: "who wrote what on a desk", cover: who, desk: true, stays: true },
    { title: "the details off a desk", cover: details, stays: true },
    { title: "the leave question in a later turn", cover: leave, turnVersion: 6, stays: true },
    { title: "a skip question in a later turn", cover: skipTurnFive, turnVersion: 6, stays: false },
    { title: "the details on a desk", cover: details, desk: true, stays: false },
  ])("$title: stays is $stays", ({ cover, desk = false, turnVersion = 5, stays }) => {
    expect(coverStillOpen(cover, { desk, turnVersion })).toBe(stays ? cover : NOTHING_OVER);
  });
});

describe("panelShown", () => {
  it.each([
    { title: "the panel that is open", cover: who, shown: "who" },
    { title: "the panel over suggestions", cover: details, suggesting: true, shown: "details" },
    { title: "a phone's suggestions", cover: NOTHING_OVER, suggesting: true, shown: "suggestions" },
    {
      title: "none for a wide screen's suggestions, which are in the page",
      cover: NOTHING_OVER,
      suggesting: true,
      phone: false,
      shown: null,
    },
    { title: "none when nothing was asked for", cover: NOTHING_OVER, shown: null },
    { title: "none under a question", cover: leave, suggesting: true, shown: null },
    { title: "none behind a phone's report", cover: report, suggesting: true, shown: null },
    {
      title: "a desk's list behind a report made from it",
      cover: report,
      desk: true,
      shown: "who",
    },
  ])("shows $title", ({ cover, suggesting = false, phone = true, desk = false, shown }) => {
    expect(panelShown(cover, { phone, suggesting, desk })).toBe(shown);
  });
});

describe("coverAfterCancel", () => {
  it.each([
    { title: "to the panel it was asked from", cover: leave, desk: false, after: who },
    { title: "to the story on a desk", cover: leave, desk: true, after: NOTHING_OVER },
    {
      title: "to the story when asked from there",
      cover: { type: "leave", from: null } as const,
      desk: false,
      after: NOTHING_OVER,
    },
  ])("goes back $title", ({ cover, desk, after }) => {
    expect(coverAfterCancel(cover, desk)).toEqual(after);
  });
});

describe("coverAfterReport", () => {
  it.each([
    { title: "to the list the report was made from", cover: report, after: who },
    {
      title: "to the story when it was made from there",
      cover: { type: "report", from: null } as const,
      after: NOTHING_OVER,
    },
    { title: "nowhere when something else has been opened since", cover: leave, after: leave },
  ])("goes $title", ({ cover, after }) => {
    expect(coverAfterReport(cover)).toEqual(after);
  });
});
