import { act, renderHook, screen } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStoryScroll } from "../../client/hooks/useStoryScroll";
import { storyLayout } from "../../client/logic/storyLayout";
import { createTextPlaces } from "../../client/platform/platformTextPlaces.native";
import { inTheme, renderPage } from "../testing/testRender";
import { PageBar, usePageBarRoom } from "./PageBar.native";

const UPRIGHT = { top: 47, bottom: 34 };
const ON_ITS_SIDE = { top: 0, bottom: 20 };
const screenInsets = vi.hoisted(() => ({ now: { top: 47, bottom: 34 } }));
const scheme = vi.hoisted((): { now: "dark" | "light" } => ({ now: "light" }));

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Platform: { OS: "ios", Version: "26.0" },
  useColorScheme: () => scheme.now,
}));
vi.mock("./useScreenInsets", () => ({ useScreenInsets: () => screenInsets.now }));
vi.mock("@expo/ui/swift-ui", () => ({
  Host: ({ children, colorScheme }: { children: ReactNode; colorScheme?: string }) =>
    createElement("div", { "data-color-scheme": colorScheme }, children),
  Rectangle: () => createElement("div", { "data-testid": "glass" }),
}));
vi.mock("@expo/ui/swift-ui/modifiers", () => ({
  foregroundStyle: () => undefined,
  glassEffect: () => undefined,
}));
// The native header, as far as the bar asks anything of it.
vi.mock("expo-router", () => ({
  Stack: {
    Screen: ({
      options,
    }: {
      options: { headerShown: boolean; headerTitle: string | (() => ReactNode) };
    }) =>
      options.headerShown ? createElement("header", null, titleOf(options.headerTitle)) : null,
  },
}));

function titleOf(title: string | (() => ReactNode)): ReactNode {
  return typeof title === "string" ? title : title();
}

function turnBar(hidden: boolean) {
  return (
    <PageBar hidden={hidden} wide={false}>
      <span>Your turn</span>
    </PageBar>
  );
}

function glassHost(): HTMLElement | null {
  return screen.getByTestId("glass").parentElement;
}

/** Measured on an iPhone 17 Pro turned on its side, as is where its writing bar starts. */
const GLASS_BOTTOM_ON_ITS_SIDE = 68;
const WRITING_BAR_TOP_ON_ITS_SIDE = 124;

describe("PageBar in a store app", () => {
  afterEach(() => {
    screenInsets.now = UPRIGHT;
    scheme.now = "light";
  });

  // Pins that the turn bar is the native header's title, in glass of the app's theme, and leaves
  // with the header.
  it("puts the bar in the native header, and hides the header on request", () => {
    const { rerender } = renderPage(turnBar(false));

    expect(screen.getByRole("banner")).toHaveTextContent("Your turn");
    expect(glassHost()).toHaveAttribute("data-color-scheme", "light");

    scheme.now = "dark";
    rerender(inTheme(turnBar(false)));
    expect(glassHost()).toHaveAttribute("data-color-scheme", "dark");

    rerender(inTheme(turnBar(true)));
    expect(screen.queryByText("Your turn")).not.toBeInTheDocument();
  });

  it("names a page that puts nothing else in the header", () => {
    renderPage(
      <PageBar hidden={false} wide={false} title="New story">
        {null}
      </PageBar>,
    );

    expect(screen.getByRole("banner")).toHaveTextContent("New story");
    expect(screen.queryByTestId("glass")).not.toBeInTheDocument();
  });

  it("leaves the header empty where there is nothing to say", () => {
    renderPage(
      <PageBar hidden={false} wide>
        {null}
      </PageBar>,
    );

    expect(screen.getByRole("banner")).toBeEmptyDOMElement();
    expect(screen.queryByTestId("glass")).not.toBeInTheDocument();
  });

  it.each([
    { wide: false, top: 47, room: 47 + 54 },
    { wide: false, top: 20, room: 20 + 54 },
    { wide: true, top: 24, room: 24 + 68 },
    { wide: false, top: 0, room: GLASS_BOTTOM_ON_ITS_SIDE + 10 },
  ])("leaves room under the header, wide: $wide, below an inset of $top", (header) => {
    const { wide, top, room } = header;
    screenInsets.now = { top, bottom: 34 };
    const { result } = renderHook(() => usePageBarRoom(wide));

    expect(result.current).toBe(room);
  });

  // Pins that the story fades out below the glass and not behind it.
  it("fades the story out past the bar on a phone on its side", () => {
    screenInsets.now = ON_ITS_SIDE;
    const { container } = renderPage(turnBar(false));

    const fade = container.querySelector("header ~ *");
    expect(fade).not.toBeNull();
    expect(fade === null ? 0 : Number.parseFloat(getComputedStyle(fade).height)).toBeGreaterThan(
      GLASS_BOTTOM_ON_ITS_SIDE,
    );
  });

  // A fade that reaches the letters washes out the first line of a story that is scrolled to its start.
  // Each line's box starts more than this far above its letters.
  it.each([{ wide: false }, { wide: true }])(
    "ends the fade above the letters of the first line, wide: $wide",
    ({ wide }) => {
      const aboveLetters = 5;
      const { container } = renderPage(
        <PageBar hidden={false} wide={wide}>
          <span>Your turn</span>
        </PageBar>,
      );
      const { result } = renderHook(() => usePageBarRoom(wide));

      const fade = container.querySelector("header ~ *");
      expect(fade).not.toBeNull();
      expect(
        fade === null ? Infinity : Number.parseFloat(getComputedStyle(fade).height),
      ).toBeLessThan(result.current + aboveLetters);
    },
  );

  it("steps aside for a writer typing on a phone on its side", () => {
    screenInsets.now = ON_ITS_SIDE;
    const viewportHeight = 402;
    const { result } = renderHook(() =>
      useStoryScroll({
        layout: storyLayout({ isWeb: false, width: 874, height: viewportHeight, textScale: 1 }),
        places: createTextPlaces(),
        opening: { type: "start" },
        topRoom: usePageBarRoom(false),
        topInset: 0,
        coveredBelow: viewportHeight - WRITING_BAR_TOP_ON_ITS_SIDE,
        keyboardUp: true,
        fieldFocused: true,
        toolsInPage: false,
        draftIsEmpty: false,
        passageCount: 1,
        followsEnd: false,
        justAdded: false,
        keepsBar: false,
      }),
    );

    act(() => {
      result.current.moved(result.current.scroller.moved({ viewportHeight, contentHeight: 2000 }));
    });

    expect(result.current.barHidden).toBe(true);
  });
});
