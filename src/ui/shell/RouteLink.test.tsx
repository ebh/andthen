// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { routerStub } from "../testing/routerStub";
import { RouteLink } from "./RouteLink";
import { RouteLink as NativeRouteLink } from "./RouteLink.native";
import { renderPage } from "../testing/testRender";

vi.mock("expo-router", () => routerStub);

describe("RouteLink", () => {
  it("hands the web anchor the route as its href", () => {
    renderPage(<RouteLink href="/sign-in">Sign in</RouteLink>);

    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
  });

  // Pins the store apps' fix for #266: `Link asChild` gives its child an `href`, and Tamagui's
  // native `Anchor` calls `Linking.openURL(href)` with it, which rejects for a path such as
  // `/sign-in`. Without this, every in-app link logs an uncaught rejection when pressed.
  it("keeps the href off the native anchor, so pressing it only navigates", () => {
    renderPage(<NativeRouteLink href="/sign-in">Sign in</NativeRouteLink>);

    expect(screen.getByRole("link", { name: "Sign in" })).not.toHaveAttribute("href");
  });
});
