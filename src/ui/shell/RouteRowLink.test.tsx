import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { routerStub } from "../testing/routerStub";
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

    const row = screen.getByRole("link", { name: "Row text" });
    expect(row.tagName).toBe("DIV");
  });
});
