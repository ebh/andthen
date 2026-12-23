import {
  passagePlacesInLines,
  samePlaces,
  type PassagePlace,
  type TextLine,
} from "../logic/marginPlaces";
import { createStore } from "../services/store";
import type { TextPiece, TextPlaces } from "./platformTextPlaces";

interface MeasuredRow {
  top: number | null;
  pieces: readonly TextPiece[];
  lines: readonly TextLine[];
}

/** React Native measures no text inside text, so a piece is found by counting characters along the lines. */
export function createTextPlaces(): TextPlaces {
  const rows = new Map<string, MeasuredRow>();
  const places = createStore<ReadonlyMap<string, PassagePlace>>(new Map());

  function set(rowId: string, change: Partial<MeasuredRow>): void {
    const row = { top: null, pieces: [], lines: [], ...rows.get(rowId), ...change };
    const ids = new Set(row.pieces.map(({ id }) => id));
    for (const [otherId, other] of rows) {
      if (otherId !== rowId && other.pieces.some(({ id }) => ids.has(id))) {
        rows.delete(otherId);
      }
    }
    rows.set(rowId, row);

    const measured = new Map<string, PassagePlace>();
    for (const { top, pieces, lines } of rows.values()) {
      if (top !== null) {
        for (const [id, place] of passagePlacesInLines(pieces, lines, top)) {
          measured.set(id, place);
        }
      }
    }
    places.update((previous) => (samePlaces(previous, measured) ? previous : measured));
  }

  return {
    subscribe: places.subscribe,
    getSnapshot: places.getSnapshot,
    measure: places.getSnapshot,
    bodyRef: () => undefined,
    rowProps: (rowId, onPlaced) => ({
      onLayout: (event) => {
        set(rowId, { top: event.nativeEvent.layout.y });
        // React Native reports a row after the lines of its text, and after the size of the page.
        onPlaced();
      },
    }),
    paragraphProps: (rowId, pieces, onPlaced) => ({
      onTextLayout: (event) => {
        set(rowId, { pieces, lines: event.nativeEvent.lines });
        onPlaced();
      },
    }),
  };
}
