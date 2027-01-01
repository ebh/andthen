import { expect, it, vi } from "vitest";

import { onNewHeight } from "./onNewHeight";

// Pins that a layout reported for a scroll alone is not a change, or a focused field holds the page.
it("reports a layout only when its height is new", () => {
  const changed = vi.fn<() => void>();
  const onLayout = onNewHeight(changed);

  for (const height of [120, 120, 150, 150, 120]) {
    onLayout({ nativeEvent: { layout: { height } } });
  }

  expect(changed).toHaveBeenCalledTimes(3);
});
