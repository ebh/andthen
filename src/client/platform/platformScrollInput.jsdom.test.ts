import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createPageScroller, type PageScroller } from "../services/pageScroller";
import { createScrollKeys, passWheelOn } from "./platformScrollInput";

const SCREEN = 800;
const UNTOUCHED = { y: 1000, inHand: false, storyHasFocus: false };
let scroller: PageScroller;
let listenForKeys: (page: unknown) => void;

beforeEach(() => {
  document.body.innerHTML = `
    <div id="page">
      <div id="story" tabindex="-1"><p id="text">Once.</p></div>
      <div id="rail"><h2 id="turn" tabindex="-1">Your turn</h2><button id="invite">Invite</button></div>
      <div id="list" style="overflow-y: auto"><button id="row">Row</button></div>
      <input id="link" />
    </div>
    <div role="dialog"><button id="outside">Close</button></div>`;
  scroller = createPageScroller();
  scroller.attach(Object.assign(find("story"), { scrollTo: () => undefined }));
  scroller.moved({ y: 1000, viewportHeight: SCREEN, contentHeight: 5000 });
  size("story", { scrolls: true });
  size("list", { scrolls: true });
  listenForKeys = createScrollKeys(scroller);
  listenForKeys(find("page"));
});

afterEach(() => {
  listenForKeys(null);
  document.body.replaceChildren();
});

describe("a key that scrolls a page", () => {
  // The browser scrolls what has focus once the key press has been heard.
  it.each([" ", "PageDown", "PageUp", "Home", "End", "ArrowDown", "ArrowUp"])(
    "goes to the story for '%s' while nothing has focus",
    (key) => {
      const event = press(document.body, key);

      expect(document.activeElement).toBe(find("story"));
      expect(event.defaultPrevented).toBe(false);
    },
  );

  it("goes to the story from words that only hold focus", () => {
    find("turn").focus();

    press(find("turn"), "PageDown");

    expect(document.activeElement).toBe(find("story"));
  });

  it("scrolls the story from a button, which keeps its focus", () => {
    find("invite").focus();

    const event = press(find("invite"), "PageUp");

    expect(scroller.isInHand()).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(find("invite"));
  });

  it.each([
    { title: "presses a button", id: "invite", key: " " },
    { title: "moves between buttons", id: "invite", key: "ArrowDown" },
    { title: "moves in a field", id: "link", key: "Home" },
    { title: "scrolls a list of its own", id: "row", key: "PageDown" },
    { title: "is already in the story", id: "text", key: "PageDown" },
    { title: "is in a dialog", id: "outside", key: "PageDown" },
    { title: "types a letter", id: "turn", key: "a" },
  ])("is left alone where it $title", ({ id, key }) => {
    const event = press(find(id), key);

    expect(event.defaultPrevented).toBe(false);
    expect(outcome()).toEqual(UNTOUCHED);
  });

  it.each(["altKey", "ctrlKey", "metaKey"])("is the browser's own with %s", (modifier) => {
    press(document.body, "ArrowUp", { [modifier]: true });

    expect(outcome()).toEqual(UNTOUCHED);
  });

  it("is left alone once something else has used it", () => {
    document.body.addEventListener(
      "keydown",
      (event) => {
        event.preventDefault();
      },
      { once: true },
    );

    press(document.body, "PageDown");

    expect(outcome()).toEqual(UNTOUCHED);
  });

  it.each([
    {
      title: "a panel lies over the story",
      hide: () => {
        find("page").setAttribute("inert", "");
      },
    },
    {
      title: "the story is not shown",
      hide: () => {
        size("story", { height: 0 });
      },
    },
    {
      title: "a dialog is open",
      hide: () => {
        document.body.lastElementChild?.setAttribute("aria-modal", "true");
      },
    },
  ])("does nothing while $title", ({ hide }) => {
    hide();

    press(document.body, "PageDown");

    expect(outcome()).toEqual(UNTOUCHED);
  });

  it("does nothing once the page has gone", () => {
    listenForKeys(null);

    press(document.body, "PageDown");

    expect(outcome()).toEqual(UNTOUCHED);
  });
});

describe("a wheel", () => {
  it.each([
    { unit: "pixels", deltaMode: 0, deltaY: 30, y: 1030 },
    { unit: "lines", deltaMode: 1, deltaY: -3, y: 892 },
    { unit: "pages", deltaMode: 2, deltaY: 1, y: 1800 },
  ])("scrolls the story in $unit over what lies beside it", ({ deltaMode, deltaY, y }) => {
    turn("invite", { deltaMode, deltaY });

    expect(scroller.position().y).toBe(y);
  });

  it.each([
    { title: "over the story, which scrolls by itself", id: "text", wheel: {} },
    { title: "over a list that scrolls", id: "row", wheel: {} },
    { title: "over a dialog", id: "outside", wheel: {} },
    { title: "that zooms the page", id: "invite", wheel: { ctrlKey: true } },
    { title: "that turns sideways", id: "invite", wheel: { deltaY: 0 } },
  ])("is left alone $title", ({ id, wheel }) => {
    turn(id, wheel);

    expect(outcome()).toEqual(UNTOUCHED);
  });

  it("scrolls the story over a list too short to scroll", () => {
    size("list", { scrolls: false });

    turn("row", {});

    expect(scroller.position().y).toBe(1100);
  });

  it("ignores what is not a wheel", () => {
    passWheelOn({ type: "scroll" }, scroller);

    expect(outcome()).toEqual(UNTOUCHED);
  });
});

function find(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (found === null) {
    throw new Error(`No element has the id "${id}"`);
  }

  return found;
}

/** jsdom lays nothing out, so an element says how tall it is only when it is told. */
function size(id: string, { height = 100, scrolls = false }): void {
  Object.defineProperties(find(id), {
    clientHeight: { value: height, configurable: true },
    scrollHeight: { value: scrolls ? height * 2 : height, configurable: true },
  });
}

function press(target: Element, key: string, modifiers: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...modifiers,
  });
  target.dispatchEvent(event);

  return event;
}

function turn(id: string, wheel: WheelEventInit): void {
  passWheelOn(
    {
      target: find(id),
      currentTarget: find("page"),
      deltaY: 100,
      deltaMode: 0,
      ctrlKey: false,
      ...wheel,
    },
    scroller,
  );
}

function outcome() {
  return {
    y: scroller.position().y,
    inHand: scroller.isInHand(),
    storyHasFocus: document.activeElement === find("story"),
  };
}
