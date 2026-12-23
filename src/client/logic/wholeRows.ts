/** The height of as many whole rows, from the first, as fit in `room`. Always at least one. */
export function wholeRowsHeight(rowHeights: readonly number[], room: number): number {
  let height = rowHeights[0] ?? 0;
  for (const rowHeight of rowHeights.slice(1)) {
    if (height + rowHeight > room) {
      return height;
    }
    height += rowHeight;
  }

  return height;
}
