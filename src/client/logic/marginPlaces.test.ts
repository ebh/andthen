import { describe, expect, it } from "vitest";

import { marginPlaces, passagePlacesInLines, samePlaces, type PassagePlace } from "./marginPlaces";

const place = (lineTop: number): PassagePlace => ({
  lineTop,
  lineHeight: 36,
  bottom: lineTop + 36,
});
const oneLine = () => ({ height: 24, firstLine: 24 });
const row = (id: string, names: string[], ruled = true) => ({
  id,
  ruled,
  names: names.map((passageId) => ({ passageId })),
});

describe("marginPlaces", () => {
  it("centres each name on the line its passage starts on", () => {
    const places = marginPlaces(
      [row("a", ["a", "b"]), row("c", ["c"])],
      new Map([
        ["a", place(0)],
        ["b", place(72)],
        ["c", place(140)],
      ]),
      oneLine,
    );

    expect([...(places?.names ?? [])]).toEqual([
      ["a", 6],
      ["b", 78],
      ["c", 146],
    ]);
    expect([...(places?.rules ?? [])]).toEqual([
      ["a", 0],
      ["c", 140],
    ]);
  });

  it("moves a name down when it would run into the one above, and drops the rule it reaches", () => {
    const places = marginPlaces(
      [row("a", ["a", "b"]), row("c", ["c"])],
      new Map([
        ["a", place(0)],
        ["b", place(0)],
        ["c", place(40)],
      ]),
      (id) => ({ height: id === "b" ? 60 : 24, firstLine: 24 }),
    );

    expect(places?.names.get("b")).toBe(30);
    expect(places?.names.get("c")).toBe(90);
    expect(places?.rules.has("c")).toBe(false);
  });

  it("draws no rule where a paragraph carries on", () => {
    const places = marginPlaces([row("a", ["a"], false)], new Map([["a", place(0)]]), oneLine);

    expect(places?.rules.size).toBe(0);
  });

  it("waits until every named passage has a place", () => {
    expect(marginPlaces([row("a", ["a", "b"])], new Map([["a", place(0)]]), oneLine)).toBeNull();
  });
});

describe("passagePlacesInLines", () => {
  const lines = ["Then the sea ", "rose. Nobody ", "spoke."].map((text, index) => ({
    text,
    y: index * 32,
    height: 32,
  }));

  it("finds the line each passage starts and ends on", () => {
    const places = passagePlacesInLines(
      [
        { id: "a", length: "Then the sea rose.".length },
        { id: "b", length: "Nobody spoke.".length },
      ],
      lines,
      100,
    );

    expect(places.get("a")).toEqual({ lineTop: 100, lineHeight: 32, bottom: 164 });
    expect(places.get("b")).toEqual({ lineTop: 132, lineHeight: 32, bottom: 196 });
  });

  it("has no place for a paragraph with no lines yet", () => {
    expect(passagePlacesInLines([{ id: "a", length: 4 }], [], 0).size).toBe(0);
  });
});

describe("samePlaces", () => {
  it("compares what was measured, not the maps", () => {
    const measured = new Map([["a", place(0)]]);

    expect(samePlaces(measured, new Map([["a", place(0)]]))).toBe(true);
    expect(samePlaces(measured, new Map([["a", place(1)]]))).toBe(false);
    expect(samePlaces(measured, new Map([["b", place(0)]]))).toBe(false);
    expect(samePlaces(measured, new Map())).toBe(false);
  });
});
