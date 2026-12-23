import { act, screen } from "@testing-library/react";
import { Text } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { SafeAreaFrame } from "./SafeAreaFrame";
import { SafeAreaFrame as NativeSafeAreaFrame } from "./SafeAreaFrame.native";

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 47, right: 3, bottom: 34, left: 5 }),
}));

describe("SafeAreaFrame", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // Pins that the web frame fills the window and adds no padding, so the browser layout does not change.
  it("fills the window without padding in a browser", () => {
    renderPage(
      <SafeAreaFrame>
        <Text>page</Text>
      </SafeAreaFrame>,
    );

    const frame = screen.getByText("page").parentElement;

    expect(frame).toHaveStyle({ flexGrow: "1" });
    expect(frame).not.toHaveStyle({ paddingBottom: "34px" });
  });

  // Pins that what a page pins to the bottom follows the keyboard up in a phone's browser, and comes
  // back down with it. The browser itself leaves the page's height alone.
  it("ends above the on-screen keyboard in a browser", () => {
    const viewport = Object.assign(new EventTarget(), { offsetTop: 0, height: 0, scale: 1 });
    vi.stubGlobal("visualViewport", viewport);
    vi.stubGlobal("scrollTo", vi.fn<() => void>());
    vi.spyOn(document.body, "clientHeight", "get").mockReturnValue(589);
    const show = (height: number): void => {
      act(() => {
        viewport.height = height;
        viewport.dispatchEvent(new Event("resize"));
      });
    };
    viewport.height = 589;
    renderPage(
      <SafeAreaFrame>
        <Text>page</Text>
      </SafeAreaFrame>,
    );
    const frame = screen.getByText("page").parentElement;

    show(287);
    expect(frame).toHaveStyle({ position: "fixed", top: "0px", height: "287px" });
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);

    // Safari has moved the part that shows down the page.
    viewport.offsetTop = 40;
    show(280);
    expect(frame).toHaveStyle({ position: "fixed", top: "40px", height: "280px" });

    viewport.offsetTop = 0;
    show(589);
    expect(frame).not.toHaveStyle({ position: "fixed" });
  });

  // Pins that a name or email field stays in view: putting the page back at the top undoes the
  // browser's own scroll to it. A passage field is left to `useKeepAboveKeyboard`, or a writer who taps
  // early in a long draft would be taken away from that line.
  it("brings a focused input, but not a passage field, back above the keyboard", async () => {
    const viewport = Object.assign(new EventTarget(), { offsetTop: 0, height: 287, scale: 1 });
    vi.stubGlobal("visualViewport", viewport);
    vi.stubGlobal("scrollTo", vi.fn<() => void>());
    vi.spyOn(document.body, "clientHeight", "get").mockReturnValue(589);
    const scrollIntoView = vi.fn<(options: ScrollIntoViewOptions) => void>();
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });
    renderPage(
      <SafeAreaFrame>
        <input aria-label="Name" />
        <textarea aria-label="Passage" />
      </SafeAreaFrame>,
    );
    const resize = async (height: number): Promise<void> => {
      act(() => {
        viewport.height = height;
        viewport.dispatchEvent(new Event("resize"));
      });
      await nextFrame();
    };

    screen.getByRole("textbox", { name: "Passage" }).focus();
    await resize(280);
    expect(scrollIntoView).not.toHaveBeenCalled();

    screen.getByRole("textbox", { name: "Name" }).focus();
    await resize(270);
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "center" });
  });

  // Pins that the store apps pad the page by the side insets alone. A page scrolls under the header
  // and the home indicator, and leaves its own room for both.
  it("pads the page by the side insets in a store app", () => {
    renderPage(
      <NativeSafeAreaFrame>
        <Text>page</Text>
      </NativeSafeAreaFrame>,
    );

    const frame = screen.getByText("page").parentElement;

    expect(frame).toHaveStyle({
      paddingRight: "3px",
      paddingLeft: "5px",
    });
    expect(frame).not.toHaveStyle({ paddingTop: "47px" });
    expect(frame).not.toHaveStyle({ paddingBottom: "34px" });
  });
});

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });
}
