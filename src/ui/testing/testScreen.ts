interface ScreenKind {
  /** At or above Tamagui's `md` breakpoint. */
  wide: boolean;
  /** A pointer that can hover, as `hoverable` in the config. */
  hover: boolean;
  /** Below Tamagui's `max-height-xs`, as a phone turned on its side is. */
  short?: boolean;
}

const listeners = new Set<() => void>();
let screenKind: ScreenKind = { wide: false, hover: false };

/**
 * Gives jsdom a `window.matchMedia` whose answers follow `setScreen`. Tamagui binds
 * `window.matchMedia` when it is first imported, so this must run before any test file imports it.
 */
export function installMatchMedia(): void {
  window.matchMedia = (query: string): MediaQueryList => {
    const list: MediaQueryList = {
      get matches() {
        return answer(query);
      },
      media: query,
      onchange: null,
      // Tamagui subscribes with the deprecated pair, so a stand-in must offer it.
      // oxlint-disable-next-line typescript/no-deprecated
      addListener: (listener) => {
        listeners.add(() => {
          listener?.call(
            list,
            Object.assign(new Event("change"), { matches: list.matches, media: query }),
          );
        });
      },
      // oxlint-disable-next-line typescript/no-deprecated
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    };

    return list;
  };
}

/** Switches the screen jsdom pretends to be and tells Tamagui, which re-reads it on each change. */
export function setScreen(next: ScreenKind): void {
  screenKind = next;
  for (const listener of listeners) {
    listener();
  }
}

export function resetScreen(): void {
  setScreen({ wide: false, hover: false });
}

function answer(query: string): boolean {
  if (query.includes("max-height")) {
    return screenKind.short ?? false;
  }

  if (query.includes("hover")) {
    return screenKind.hover;
  }

  return query.includes("min-width") === screenKind.wide;
}

/**
 * Gives jsdom a window of this size, for both `useWindowDimensions` and Tamagui's media queries,
 * and the font set that a wide story page listens to. Call it before rendering.
 */
export function setViewport(width: number, height: number): void {
  Object.defineProperty(document.documentElement, "clientWidth", {
    value: width,
    configurable: true,
  });
  Object.defineProperty(document.documentElement, "clientHeight", {
    value: height,
    configurable: true,
  });
  Object.defineProperty(document, "fonts", { value: new EventTarget(), configurable: true });
  // jsdom cannot scroll an element into view.
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    value: () => undefined,
    configurable: true,
  });
  setScreen({ wide: width >= 768, hover: width >= 960 });
  window.dispatchEvent(new Event("resize"));
}

/** Gives up before the shortest test timeout, so a stuck wait cannot hold `act` open. */
const SETTLE_CHECKS = 40;
// What the page changes once it has heard its size is measured in the next pass.
const SETTLED_AFTER_PASSES = 3;

interface Box {
  top: number;
  height: number;
  width?: number;
}

/**
 * Gives jsdom, which lays nothing out, the geometry a scrolling page reads: boxes a test can set,
 * the `onLayout` events that follow from them and a scroll that happens. Tamagui decides whether
 * it reports layout when it is first imported, so this must run in `vi.hoisted`.
 */
export function installLayout() {
  const boxes = new WeakMap<Element, Box>();
  const placed = new WeakSet<Element>();
  const scrolls: number[] = [];
  // Taken now, so a wait still ends if it is started under fake timers.
  const wait = globalThis.setTimeout.bind(globalThis);
  let change = 0;
  let passes = 0;
  let measuring = false;
  const box = (element: Element): Box => boxes.get(element) ?? { top: 0, height: 0 };
  const rect = (element: Element): DOMRect => {
    const { top, height, width = 0 } = box(element);

    return new DOMRect(0, top, width, height);
  };

  // Tamagui measures every few frames; a test should not wait for them.
  process.env["TAMAGUI_LAYOUT_FRAME_SKIP"] = "0";
  Object.defineProperty(window, "IntersectionObserver", {
    value: class {
      readonly report: (entries: { target: Element; boundingClientRect: DOMRect }[]) => void;
      constructor(report: (entries: { target: Element; boundingClientRect: DOMRect }[]) => void) {
        this.report = report;
      }
      observe(target: Element): void {
        if (!measuring) {
          measuring = true;
          queueMicrotask(() => {
            measuring = false;
            passes += 1;
          });
        }
        queueMicrotask(() => {
          this.report([{ target, boundingClientRect: rect(target) }]);
        });
      }
      unobserve(): void {}
      disconnect(): void {}
    },
    configurable: true,
  });
  Object.defineProperty(Element.prototype, "getBoundingClientRect", {
    value(this: Element) {
      return rect(this);
    },
    configurable: true,
  });
  Object.defineProperty(Element.prototype, "scroll", {
    value(this: Element, { top }: { top: number }) {
      scrolls.push(top);
      Object.defineProperty(this, "scrollTop", { value: top, writable: true, configurable: true });
    },
    configurable: true,
  });

  return {
    /** Every place the page has scrolled itself to, oldest first. */
    scrolls,
    place(element: Element, next: Partial<Box>): void {
      placed.add(element);
      boxes.set(element, { ...box(element), ...next });
      // Tamagui tells an element nothing about a size its child already reported for it, unless
      // the element's own parent has changed too.
      const parent = element.parentElement;
      if (parent !== null && !placed.has(parent)) {
        change += 1;
        boxes.set(parent, { top: 0, height: change });
      }
    },
    /** Waits until the page has heard about its new geometry. */
    settle(): Promise<void> {
      // Tamagui waits longer between measurements on a busy machine, so time alone is no guide.
      const enough = passes + SETTLED_AFTER_PASSES;

      return new Promise((resolve, reject) => {
        let checksLeft = SETTLE_CHECKS;
        const check = (): void => {
          if (passes >= enough) {
            resolve();
          } else if (checksLeft === 0) {
            reject(new Error("The layout loop has stopped. Did fake timers run in this file?"));
          } else {
            checksLeft -= 1;
            wait(check, 80);
          }
        };
        wait(check, 80);
      });
    },
  };
}
