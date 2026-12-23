import { describe, expect, it } from "vitest";

import { roomBelow } from "./roomBelow";

const phone = {
  inPage: false,
  composing: false,
  wide: false,
  dock: "empty",
  covered: 0,
  keyboard: 0,
  inset: 0,
  textScale: 1,
} as const;

describe("roomBelow", () => {
  it.each([
    { title: "a small gap when nothing covers the foot", foot: phone, room: 120 },
    {
      title: "room for the main button before a phone's writer starts",
      foot: { ...phone, composing: true },
      room: 164,
    },
    {
      title: "what the writing bar and the keyboard cover, and a little more",
      foot: { ...phone, composing: true, dock: "write", covered: 90, keyboard: 300 },
      room: 418,
    },
    {
      title: "less beside an iPad's bar, which has no main button to come",
      foot: { ...phone, composing: true, wide: true },
      room: 120,
    },
    {
      title: "room for a message once the tools are in the page",
      foot: { ...phone, inPage: true, composing: true, covered: 90, keyboard: 300 },
      room: 80,
    },
    {
      title: "more there while the main button shows",
      foot: { ...phone, inPage: true, composing: true, dock: "go" },
      room: 110,
    },
    {
      title: "the same room for a reader",
      foot: { ...phone, inPage: true },
      room: 80,
    },
    {
      title: "more for a message in large text, above the system's own strip",
      foot: { ...phone, inset: 34, textScale: 2 },
      room: 160,
    },
    {
      title: "the main button's height and a message in large text above it",
      foot: { ...phone, composing: true, dock: "go", covered: 95, inset: 34, textScale: 2 },
      room: 215,
    },
    {
      title: "as much for one on an iPad with large text",
      foot: { ...phone, inPage: true, wide: true, inset: 20, textScale: 2 },
      room: 140,
    },
  ] as const)("leaves $title", ({ foot, room }) => {
    expect(roomBelow(foot)).toBe(room);
  });
});
