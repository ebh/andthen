import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { push, routerStub } from "../testing/routerStub";
import { RouteRowLink } from "./RouteRowLink";
import { RouteRowLink as NativeRouteRowLink } from "./RouteRowLink.native";
import { renderPage } from "../testing/testRender";

vi.mock("expo-router", () => routerStub);

describe("RouteRowLink", () => {
  it("hands the web anchor the route as its href", () => {
    renderPage(<RouteRowLink href="/abc12">Row text</RouteRowLink>);

    expect(screen.getByRole("link", { name: "Row text" })).toHaveAttribute("href", "/abc12");
  });

  // Pins the store apps' row as a view, not Tamagui's `Anchor`: an `Anchor` is a native `Text`,
  // which iOS labels with nothing when it holds views, so the stories list showed rows with no words
  // to VoiceOver or Maestro (#410). A view is named by the texts inside it. Without this, the row
  // can slip back to an `Anchor` unseen, since web renders both as a link named by its content.
  it("is a link that is not a text element, named by its content", () => {
    renderPage(<NativeRouteRowLink href="/abc12">Row text</NativeRouteRowLink>);

    // React Native Web draws both as an `a`; a view is a flex box and a text is not.
    expect(screen.getByRole("link", { name: "Row text" })).toHaveStyle({ display: "flex" });
  });

  // Pins that a press on the row reaches the router. The row's element sits between the two, and one
  // that takes no press leaves every story in the list dead in the store apps.
  it("opens its route when it is pressed", () => {
    renderPage(<NativeRouteRowLink href="/abc12">Row text</NativeRouteRowLink>);

    fireEvent.click(screen.getByRole("link", { name: "Row text" }));

    expect(push).toHaveBeenCalledExactlyOnceWith("/abc12");
  });

  // Pins that a pressed row shows it, and stops once the finger lifts. `Link asChild` drops a
  // `style` that is a function, so the usual way to draw a `Pressable`'s press shows nothing.
  it("lights the row while it is pressed", async () => {
    renderPage(<NativeRouteRowLink href="/abc12">Row text</NativeRouteRowLink>);
    const row = screen.getByRole("link", { name: "Row text" });
    const atRest = colour();

    fireEvent.mouseDown(row);
    await waitFor(() => {
      expect(colour()).not.toBe(atRest);
    });
    fireEvent.mouseUp(row);
    await waitFor(() => {
      expect(colour()).toBe(atRest);
    });
  });
});

function colour(): string {
  return getComputedStyle(screen.getByText("Row text")).backgroundColor;
}
