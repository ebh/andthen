export interface PassagePlace {
  lineTop: number;
  lineHeight: number;
  bottom: number;
}

export interface MarginRow {
  id: string;
  names: readonly { passageId: string }[];
  ruled: boolean;
}

export interface MarginPlaces {
  names: ReadonlyMap<string, number>;
  rules: ReadonlyMap<string, number>;
}

export interface NameSize {
  height: number;
  firstLine: number;
}

const CLEAR_OF_RULE = 2;

/** Null until every passage that has a name has been measured. */
export function marginPlaces(
  rows: readonly MarginRow[],
  passages: ReadonlyMap<string, PassagePlace>,
  sizeOf: (passageId: string) => NameSize,
): MarginPlaces | null {
  const names = new Map<string, number>();
  const rules = new Map<string, number>();
  let filledTo = Number.NEGATIVE_INFINITY;

  for (const row of rows) {
    const first = row.names[0];
    const start = first === undefined ? undefined : passages.get(first.passageId);
    if (start === undefined) {
      return null;
    }
    const rowTop = start.lineTop;
    if (row.ruled && filledTo <= rowTop - CLEAR_OF_RULE) {
      rules.set(row.id, rowTop);
    }

    for (const { passageId } of row.names) {
      const place = passages.get(passageId);
      if (place === undefined) {
        return null;
      }
      const size = sizeOf(passageId);
      const level = place.lineTop + (place.lineHeight - size.firstLine) / 2;
      const top = Math.max(level, filledTo);
      names.set(passageId, top);
      filledTo = top + size.height;
    }
  }

  return { names, rules };
}

export interface TextLine {
  text: string;
  y: number;
  height: number;
}

/** `lengths` are in characters as drawn, and one space separates the passages. */
export function passagePlacesInLines(
  passages: readonly { id: string; length: number }[],
  lines: readonly TextLine[],
  top: number,
): Map<string, PassagePlace> {
  const places = new Map<string, PassagePlace>();
  const ends: number[] = [];
  let total = 0;
  for (const line of lines) {
    total += line.text.length;
    ends.push(total);
  }
  const lineAt = (position: number): TextLine | undefined => {
    const index = ends.findIndex((end) => position < end);

    return index === -1 ? lines.at(-1) : lines[index];
  };

  let start = 0;
  for (const { id, length } of passages) {
    const first = lineAt(start);
    const last = lineAt(Math.max(start, start + length - 1));
    if (first !== undefined && last !== undefined) {
      places.set(id, {
        lineTop: top + first.y,
        lineHeight: first.height,
        bottom: top + last.y + last.height,
      });
    }
    start += length + 1;
  }

  return places;
}

export function samePlaces(
  a: ReadonlyMap<string, PassagePlace>,
  b: ReadonlyMap<string, PassagePlace>,
): boolean {
  return (
    a.size === b.size &&
    [...a].every(([id, place]) => {
      const other = b.get(id);

      return (
        other !== undefined &&
        other.lineTop === place.lineTop &&
        other.lineHeight === place.lineHeight &&
        other.bottom === place.bottom
      );
    })
  );
}
