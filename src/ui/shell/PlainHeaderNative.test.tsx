import { Theme } from "tamagui";
import { beforeEach, expect, it, vi } from "vitest";

import { tamaguiConfig } from "../../../tamagui.config";
import { inTheme, renderPage } from "../testing/testRender";
import { PageBar } from "./PageBar.native";
import { PlainHeader } from "./PlainHeader.native";

const header = vi.hoisted((): { options: object } => ({ options: {} }));

vi.mock("./useScreenInsets", () => ({ useScreenInsets: () => ({ top: 47, bottom: 34 }) }));
vi.mock("@expo/ui/swift-ui", () => ({ Host: () => null, Rectangle: () => null }));
vi.mock("@expo/ui/swift-ui/modifiers", () => ({
  foregroundStyle: () => undefined,
  glassEffect: () => undefined,
}));
// The router adds each page's options to those already set, for as long as the route is open.
vi.mock("expo-router", () => ({
  Stack: {
    Screen: ({ options }: { options: object }) => {
      header.options = { ...header.options, ...options };

      return null;
    },
  },
}));

beforeEach(() => {
  header.options = {};
});

function plainHeaderIn(scheme: "light" | "dark") {
  return (
    <Theme name={scheme}>
      <PlainHeader />
    </Theme>
  );
}

function headerColour(scheme: "light" | "dark") {
  return { headerStyle: { backgroundColor: tamaguiConfig.themes[scheme].background.val } };
}

// Pins that no white band sits over the page, whose header the router otherwise paints white.
it("gives the header the page's colour, and follows a change of scheme", () => {
  const { rerender } = renderPage(plainHeaderIn("light"));
  expect(header.options).toMatchObject(headerColour("light"));

  rerender(inTheme(plainHeaderIn("dark")));
  expect(header.options).toMatchObject(headerColour("dark"));
});

// Pins that the story is not cut off by a solid band behind the glass bar once someone has joined.
it("is clear again once the story takes its place", () => {
  renderPage(<PlainHeader />);

  renderPage(
    <PageBar hidden={false} wide={false}>
      <span>Your turn</span>
    </PageBar>,
  );

  expect(header.options).toMatchObject({
    headerTransparent: true,
    headerStyle: { backgroundColor: "transparent" },
  });
});

// Pins that a join form, or a story that is gone, has a header to go back with, even when the
// reader had scrolled the story's own bar away. Every option the story sets must be set back.
it("sets back every header option the story page sets", () => {
  renderPage(
    <PageBar hidden wide={false}>
      <span>Your turn</span>
    </PageBar>,
  );
  const setByStory = Object.keys(header.options);
  header.options = {};

  renderPage(<PlainHeader />);

  expect(Object.keys(header.options).toSorted()).toEqual(setByStory.toSorted());
  expect(header.options).toMatchObject({
    headerShown: true,
    headerTransparent: false,
    headerTitle: "",
  });
});
