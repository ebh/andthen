/**
 * Wraps `report` so it hears a set of authors only when it differs from the last one. Showing the
 * same authors again says nothing new, and a repeat would fetch the list of blocks again.
 */
export function whenAuthorsChange(
  report: (userIds: readonly string[]) => void,
): (userIds: readonly string[]) => void {
  let reported: ReadonlySet<string> = new Set();

  return (userIds) => {
    const next = new Set(userIds);
    if (next.size === reported.size && [...next].every((userId) => reported.has(userId))) {
      return;
    }

    reported = next;
    report([...next]);
  };
}
