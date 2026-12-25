import { afterEach, describe, expect, it, vi } from "vitest";

import { focusAtEnd, focusIsLostOrOn, focusStaysIn } from "./platformFocus";

afterEach(() => {
  document.body.replaceChildren();
});

// Pins that the page hears where the caret went, which Safari does not say for code that moves it.
it("focuses a field after its last character, and says the caret moved", () => {
  const field = document.body.appendChild(document.createElement("textarea"));
  field.value = "The gate creaked";
  const heard = vi.fn<() => void>();
  document.body.addEventListener("selectionchange", heard);

  focusAtEnd(field);

  expect(field).toHaveFocus();
  expect(field.selectionStart).toBe(field.value.length);
  expect(heard).toHaveBeenCalled();
});

it("says whether focus is nowhere or on the one asked about", () => {
  const { buttons } = twoButtons();
  buttons.inside.id = "add";

  expect(focusIsLostOrOn("add")).toBe(true);
  buttons.inside.focus();
  expect(focusIsLostOrOn("add")).toBe(true);
  buttons.outside.focus();
  expect(focusIsLostOrOn("add")).toBe(false);
});

describe("focusStaysIn", () => {
  it.each([
    { title: "stays when it moves to something inside", to: "inside", stays: true },
    { title: "leaves when it moves outside", to: "outside", stays: false },
  ])("$title", ({ to, stays }) => {
    const { place, buttons } = twoButtons();

    expect(
      focusStaysIn({ relatedTarget: to === "inside" ? buttons.inside : buttons.outside }, [
        null,
        place,
      ]),
    ).toBe(stays);
  });

  // A browser names nothing as next when its window loses focus, and gives focus back on return.
  it.each([
    { title: "stays while another window has it", focusKept: true },
    { title: "leaves when nothing takes it", focusKept: false },
  ])("$title", ({ focusKept }) => {
    const { place, buttons } = twoButtons();
    if (focusKept) {
      buttons.inside.focus();
    }

    expect(focusStaysIn({ relatedTarget: null }, [place])).toBe(focusKept);
  });
});

function twoButtons() {
  const place = document.body.appendChild(document.createElement("div"));
  const inside = place.appendChild(document.createElement("button"));
  const outside = document.body.appendChild(document.createElement("button"));

  return { place, buttons: { inside, outside } };
}
