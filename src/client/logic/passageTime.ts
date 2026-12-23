const DAY_MS = 24 * 60 * 60_000;
const JUST_NOW_MS = 60_000;

const time = new Intl.DateTimeFormat("en-AU", { hour: "numeric", minute: "2-digit" });
const weekday = new Intl.DateTimeFormat("en-AU", { weekday: "long" });
const date = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long" });
const dateAndYear = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

export function describePassageTime(createdAt: number, now: number): string {
  if (now - createdAt < JUST_NOW_MS) {
    return "Just now";
  }

  const at = new Date(createdAt);
  const daysAgo = Math.round((startOfDay(now) - startOfDay(createdAt)) / DAY_MS);
  if (daysAgo <= 0) {
    return `Today, ${clockTime(at)}`;
  }
  if (daysAgo === 1) {
    return `Yesterday, ${clockTime(at)}`;
  }
  if (daysAgo < 7) {
    return `${weekday.format(at)}, ${clockTime(at)}`;
  }

  return at.getFullYear() === new Date(now).getFullYear()
    ? date.format(at)
    : dateAndYear.format(at);
}

// Engines differ on the space before "am", so it is always a plain one that does not break.
function clockTime(at: Date): string {
  return time.format(at).replace(/\s/gu, "\u00A0");
}

function startOfDay(moment: number): number {
  return new Date(moment).setHours(0, 0, 0, 0);
}
