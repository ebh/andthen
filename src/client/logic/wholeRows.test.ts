import { expect, it } from "vitest";

import { wholeRowsHeight } from "./wholeRows";

it.each([
  { what: "all of them when they fit exactly", room: 134, height: 134 },
  { what: "none of a row that does not fit whole", room: 133, height: 96 },
  { what: "no later row in place of a tall one", room: 57, height: 38 },
  { what: "the first row even in no room", room: 0, height: 38 },
])("measures $what", ({ room, height }) => {
  expect(wholeRowsHeight([38, 58, 38], room)).toBe(height);
});

it("measures nothing as no height", () => {
  expect(wholeRowsHeight([], 100)).toBe(0);
});
