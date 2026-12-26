import type { ScrollPosition } from "../logic/barHiding";
import { caretScroll } from "../logic/caretScroll";
import { heightOf, topWithin } from "./pageMeasure";
import type { PageScroller } from "./pageScroller";

export interface FieldPlace {
  /** What must show: the field, with its label and hint where it has them. */
  field: unknown;
  /** For a field of many lines: the text up to the caret laid out again, and the height of one line. */
  caret?: { text: unknown; lineHeight: number };
  /** What is said under the field about it, which shows with the caret's line if both fit. */
  under?: unknown;
}

/** What a field tells the page around it. */
export interface PageFields {
  /** Keeps the field in view from now on, as the keyboard opens and the page changes size. */
  focused: (place: () => FieldPlace) => void;
  blurred: () => void;
  /** The text or the caret has moved. */
  changed: () => void;
}

export interface FieldInView {
  bodyRef: (node: unknown) => void;
  /** Takes the page's action where it follows the text, which shows with the field if both fit. */
  actionRef: (node: unknown) => void;
  fields: PageFields;
  /** Hears each place the page is in. A scroll moves nothing: the reader may look elsewhere. */
  moved: (position: ScrollPosition, page: PageView) => void;
}

interface PageView {
  /** What a bar hides at the top of the page. */
  coveredAbove: number;
  animates: boolean;
}

const ROOM_BELOW = 12;

export function createFieldInView(scroller: PageScroller): FieldInView {
  let body: unknown = null;
  let action: unknown = null;
  let focusedPlace: (() => FieldPlace) | null = null;
  let page: PageView = { coveredAbove: 0, animates: false };
  let size = "";

  function show(): void {
    measureViewport();
    const place = focusedPlace?.();
    const top = topWithin(place?.field, body);
    const { viewportHeight } = scroller.position();
    if (place === undefined || top === null || viewportHeight === 0) {
      return;
    }

    const height = heightOf(place.field);
    const bottom = top + Math.min(heightOf(place.caret?.text) || height, height);
    const lineHeight = place.caret?.lineHeight ?? height;
    // `caretScroll` keeps the line above in view too.
    const room = viewportHeight - page.coveredAbove - 2 * lineHeight - ROOM_BELOW;
    // How far under the caret's line each thing ends, and nothing for one too far down to show with it.
    const downTo = (node: unknown): number => {
      const down = (topWithin(node, body) ?? bottom) + heightOf(node) - bottom;

      return down <= room ? Math.max(0, down) : 0;
    };
    const target = caretScroll({
      caret: { top: bottom - lineHeight, bottom },
      scrolledTo: scroller.headingTo(),
      viewportHeight,
      covered: { top: page.coveredAbove, bottom: 0 },
      below: ROOM_BELOW + Math.max(downTo(place.under), downTo(action)),
    });
    if (target !== null) {
      scroller.scrollTo(target, page.animates);
    }
  }

  // Tamagui's ScrollView on the web does not always report a change of its own height to `onLayout`.
  function measureViewport(): void {
    const viewportHeight = heightOf(scroller.element());
    if (viewportHeight > 0) {
      scroller.moved({ viewportHeight });
    }
  }

  return {
    bodyRef: (node) => {
      body = node;
    },
    actionRef: (node) => {
      action = node;
    },
    fields: {
      focused: (place) => {
        focusedPlace = place;
        show();
      },
      blurred: () => {
        focusedPlace = null;
      },
      changed: show,
    },
    moved: ({ viewportHeight, contentHeight }, seen) => {
      page = seen;
      const newSize = `${viewportHeight.toString()} ${contentHeight.toString()}`;
      if (newSize !== size) {
        size = newSize;
        show();
      }
    },
  };
}
