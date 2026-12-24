import type { ComponentProps } from "react";
import { expect, it, vi } from "vitest";

import { tamaguiConfig } from "../../../tamagui.config";
import { inTheme, renderPage } from "../testing/testRender";
import { EdgeFade } from "./EdgeFade";

const styleOfView = vi.hoisted(() => vi.fn<(style: unknown) => void>());

// jsdom drops `experimental_backgroundImage`, a style only React Native draws, so the gradient is
// read from what the component hands to its view. The view itself is the real one.
vi.mock("tamagui", async (importOriginal) => {
  const tamagui = await importOriginal<typeof import("tamagui")>();

  return {
    ...tamagui,
    YStack: (props: ComponentProps<typeof tamagui.YStack>) => {
      styleOfView(props.style);

      return <tamagui.YStack {...props} />;
    },
  };
});

const background = tamaguiConfig.themes.light.background.val;

/** A gradient that is the background's colour up to `from`, then fades out to nothing. */
const gradient = (direction: string, from: string) => ({
  experimental_backgroundImage: `linear-gradient(${direction}, ${background} ${from}, ${background}00)`,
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
  expect(styleOfView).toHaveBeenLastCalledWith(gradient("to bottom", "78px"));

  rerender(inTheme(<EdgeFade edge="bottom" height={50} fade={10} />));
  expect(view()).toHaveStyle({ bottom: "0px", height: "50px" });
  expect(view()).not.toHaveStyle({ top: "0px" });
  expect(view()).not.toHaveStyle({ zIndex: "1" });
  expect(styleOfView).toHaveBeenLastCalledWith(gradient("to top", "40px"));

  rerender(inTheme(<EdgeFade edge="top" height={30} solid />));
  expect(view()).toHaveStyle({ height: "30px", backgroundColor: "var(--background)" });
  expect(styleOfView).toHaveBeenLastCalledWith(undefined);
});
