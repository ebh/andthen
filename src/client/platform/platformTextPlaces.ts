import { PIECE_ID_PREFIX } from "../logic/pieceId";
import { samePlaces, type PassagePlace } from "../logic/marginPlaces";
import { createStore, type Store } from "../services/store";

export interface TextPiece {
  id: string;
  length: number;
}

/** A piece is a `Text` whose `id` is `pieceId`, inside a paragraph, inside a row, inside the body. */
export interface TextPlaces extends Store<ReadonlyMap<string, PassagePlace>> {
  bodyRef: (node: unknown) => void;
  measure: () => ReadonlyMap<string, PassagePlace>;
  rowProps: (rowId: string, onPlaced: () => void) => { onLayout?: (event: LayoutEvent) => void };
  paragraphProps: (
    rowId: string,
    pieces: readonly TextPiece[],
    onPlaced: () => void,
  ) => { onTextLayout?: (event: TextLayoutEvent) => void };
}

export interface LayoutEvent {
  nativeEvent: { layout: { y: number } };
}

export interface TextLayoutEvent {
  nativeEvent: { lines: readonly { text: string; y: number; height: number }[] };
}

export function createTextPlaces(): TextPlaces {
  let body: HTMLElement | null = null;

  const places = createStore<ReadonlyMap<string, PassagePlace>>(new Map(), () => {
    const resized = new ResizeObserver(measure);
    const changed = new MutationObserver(measure);
    if (body !== null) {
      resized.observe(body);
      changed.observe(body, { childList: true, subtree: true, characterData: true });
    }
    // A font that swaps in can move a line break without changing any height.
    const { fonts } = document;
    fonts.addEventListener("loadingdone", measure);

    return () => {
      resized.disconnect();
      changed.disconnect();
      fonts.removeEventListener("loadingdone", measure);
    };
  });

  function measure(): ReadonlyMap<string, PassagePlace> {
    if (body === null) {
      return places.getSnapshot();
    }

    const measured = new Map<string, PassagePlace>();
    const top = body.getBoundingClientRect().top;
    for (const piece of body.querySelectorAll(`[id^="${PIECE_ID_PREFIX}"]`)) {
      const lines = piece.getClientRects();
      const first = lines[0];
      const last = lines[lines.length - 1];
      if (first !== undefined && last !== undefined && piece.parentElement !== null) {
        const lineHeight = Number.parseFloat(getComputedStyle(piece.parentElement).lineHeight);
        // An inline box is only as tall as its letters, centred in the line.
        const half = lineHeight / 2;
        measured.set(piece.id.slice(PIECE_ID_PREFIX.length), {
          lineTop: (first.top + first.bottom) / 2 - half - top,
          lineHeight,
          bottom: (last.top + last.bottom) / 2 + half - top,
        });
      }
    }
    places.update((previous) => (samePlaces(previous, measured) ? previous : measured));

    return places.getSnapshot();
  }

  return {
    subscribe: places.subscribe,
    getSnapshot: places.getSnapshot,
    measure,
    bodyRef(node) {
      body = node instanceof HTMLElement ? node : null;
      measure();
    },
    rowProps: () => ({}),
    paragraphProps: () => ({}),
  };
}
