import { describe, expect, it } from "vitest";

import { pieceId } from "./pieceId";

describe("pieceId", () => {
  it("marks the ID of a passage", () => {
    expect(pieceId("p1")).toBe("piece-p1");
  });
});
