import { describe, expect, it } from "vitest";

import { roomBelow } from "./roomBelow";

const phone = {
  inPage: false,
  composing: false,
  wide: false,
  dock: "empty",
  covered: 0,
  keyboard: 0,
} as const;

describe("roomBelow", () => {
  it.each([
    { title: "a small gap when nothing covers the foot", foot: phone, room: 100 },
    {
      title: "room for the main button before a phone's writer starts",
      foot: { ...phone, composing: true },
      room: 144,
    },
    {
      title: "what the writing bar and the keyboard cover, and a little more",
      foot: { ...phone, composing: true, dock: "write", covered: 90, keyboard: 300 },
      room: 418,
    },
    {
      title: "less beside an iPad's bar, which has no main button to come",
      foot: { ...phone, composing: true, wide: true },
      room: 100,
    },
    {
      title: "only the page's own margin once the tools are in the page",
      foot: { ...phone, inPage: true, composing: true, covered: 90, keyboard: 300 },
      room: 70,
    },
    {
      title: "more there while the main button shows",
      foot: { ...phone, inPage: true, composing: true, dock: "go" },
      room: 110,
    },
    {
      title: "the same margin for a reader",
      foot: { ...phone, inPage: true },
      room: 80,
    },
  ] as const)("leaves $title", ({ foot, room }) => {
    expect(roomBelow(foot)).toBe(room);
  });
});
