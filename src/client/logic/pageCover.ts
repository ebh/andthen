export type OpenPanel = "details" | "who" | "suggestions";

type AskedFrom = Exclude<OpenPanel, "suggestions"> | null;

/** What the reader has opened over the story. A phone's suggestions follow from asking for them. */
export type PageCover =
  | { type: "none" }
  | { type: "panel"; panel: Exclude<OpenPanel, "suggestions"> }
  | { type: "leave"; from: AskedFrom }
  | { type: "skip"; from: AskedFrom; turnVersion: number };

export const NOTHING_OVER: PageCover = { type: "none" };

/** A desk shows the story's details in the rail, and a question about a turn ends with that turn. */
export function coverStillOpen(
  cover: PageCover,
  { desk, turnVersion }: { desk: boolean; turnVersion: number },
): PageCover {
  const outdated =
    (cover.type === "panel" && cover.panel === "details" && desk) ||
    (cover.type === "skip" && cover.turnVersion !== turnVersion);

  return outdated ? NOTHING_OVER : cover;
}

export function panelShown(
  cover: PageCover,
  { phone, suggesting }: { phone: boolean; suggesting: boolean },
): OpenPanel | null {
  if (cover.type === "panel") {
    return cover.panel;
  }

  return cover.type === "none" && phone && suggesting ? "suggestions" : null;
}

export function coverAfterCancel(cover: PageCover, desk: boolean): PageCover {
  return (cover.type === "skip" || cover.type === "leave") && cover.from !== null && !desk
    ? { type: "panel", panel: cover.from }
    : NOTHING_OVER;
}
