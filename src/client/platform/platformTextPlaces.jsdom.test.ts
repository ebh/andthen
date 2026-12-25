import { afterEach, expect, it, vi } from "vitest";

import { createTextPlaces } from "./platformTextPlaces";

afterEach(() => {
  vi.unstubAllGlobals();
});

// Pins that the font listener comes off the font set it was added to. `useStoryScroll` lets go of
// the places up to two seconds after its page has closed. If this looked the page up again then, a
// component test that had already ended would fail the whole run.
it("stops listening for fonts after the page has gone", () => {
  const fonts = new EventTarget();
  const added = vi.spyOn(fonts, "addEventListener");
  const removed = vi.spyOn(fonts, "removeEventListener");
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = () => undefined;
      disconnect = () => undefined;
    },
  );
  vi.stubGlobal("document", { fonts });
  const stop = createTextPlaces().subscribe(() => undefined);

  vi.stubGlobal("document", undefined);
  stop();

  expect(added).toHaveBeenCalledOnce();
  expect(removed.mock.calls).toEqual(added.mock.calls);
});
