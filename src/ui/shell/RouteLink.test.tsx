import { screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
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

  it.each([
    { platform: "web", Link: RouteLink },
    { platform: "store app", Link: NativeRouteLink },
  ])("tells the $platform page when it is pressed", async ({ Link }) => {
    const pressed = vi.fn<() => void>();
    renderPage(
      <Link href="/sign-in" onPress={pressed}>
        Sign in
      </Link>,
    );

    await userEvent.setup().click(screen.getByRole("link", { name: "Sign in" }));

    expect(pressed).toHaveBeenCalledOnce();
  });
});
