import type { ComponentProps } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { tamaguiConfig } from "../../../tamagui.config";
import { inTheme, renderPage } from "../testing/testRender";
import { EdgeFade, FADE } from "./EdgeFade";

const styleOfView = vi.hoisted(() => vi.fn<(style: unknown) => void>());
const platform = vi.hoisted(() => ({ isWeb: true }));

// jsdom drops `experimental_backgroundImage`, a style only React Native draws, so the gradient is
// read from what the component hands to its view. The view itself is the real one.
vi.mock("tamagui", async (importOriginal) => {
  const tamagui = await importOriginal<typeof import("tamagui")>();

  return {
    ...tamagui,
    get isWeb() {
      return platform.isWeb;
    },
    YStack: (props: ComponentProps<typeof tamagui.YStack>) => {
      styleOfView(props.style);

      return <tamagui.YStack {...props} />;
    },
  };
});

const background = tamaguiConfig.themes.light.background.val;

/** A gradient that is the background's colour up to `from`, then fades out to nothing. */
const gradient = (direction: string, from: string): string =>
  `linear-gradient(${direction}, ${background} ${from}, ${background}00)`;

beforeEach(() => {
  platform.isWeb = true;
});

// Pins where each fade sits, how tall it is, which way it fades and from where. Without it a fade
// drawn upside down, or one that covers the line it should leave readable, passes every check.
it("fades the page's background out from the edge it sits on, or covers it", () => {
  const { container, rerender } = renderPage(<EdgeFade edge="top" height={100} />);
  const view = (): Element | null => container.querySelector(".is_View");

  expect(view()).toHaveStyle({
    position: "absolute",
    top: "0px",
    left: "0px",
    right: "0px",
    height: "100px",
    zIndex: "1",
    pointerEvents: "none",
  });
  expect(view()).not.toHaveStyle({ bottom: "0px" });
  expect(styleOfView).toHaveBeenLastCalledWith({ backgroundImage: gradient("to bottom", "78px") });

  rerender(inTheme(<EdgeFade edge="bottom" height={50} fade={10} />));
  expect(view()).toHaveStyle({ bottom: "0px", height: "50px" });
  expect(view()).not.toHaveStyle({ top: "0px" });
  expect(view()).not.toHaveStyle({ zIndex: "1" });
  expect(styleOfView).toHaveBeenLastCalledWith({ backgroundImage: gradient("to top", "40px") });

  rerender(inTheme(<EdgeFade edge="top" height={30} solid />));
  expect(view()).toHaveStyle({ height: "30px", backgroundColor: "var(--background)" });
  expect(styleOfView).toHaveBeenLastCalledWith(undefined);
});

// Pins that each platform gets the gradient by the name it draws. A browser ignores the name React
// Native uses, and text then ends in a hard line cut through the middle of its letters.
it("names the gradient as a browser or a store app knows it", () => {
  const { container, rerender } = renderPage(<EdgeFade edge="bottom" height={FADE} />);
  expect(container.querySelector<HTMLElement>(".is_View")?.style.backgroundImage).toMatch(
    /^linear-gradient\(to top, /u,
  );

  platform.isWeb = false;
  rerender(inTheme(<EdgeFade edge="bottom" height={FADE} />));
  expect(styleOfView).toHaveBeenLastCalledWith({
    experimental_backgroundImage: gradient("to top", "0px"),
  });
});
