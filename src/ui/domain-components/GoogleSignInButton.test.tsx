import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { providerButtonColours } from "../../client/logic/providerButtonColours";
import { inTheme, renderPage } from "../testing/testRender";
import { GoogleSignInButton } from "./GoogleSignInButton";

const themeName = vi.hoisted(() => vi.fn<() => "light" | "dark">());

vi.mock("../../client/hooks/useThemeName", () => ({ useThemeName: themeName }));
vi.mock("./google-logo-dark.png", () => ({ default: "https://logo.test/dark.png" }));
vi.mock("./google-logo-light.png", () => ({ default: "https://logo.test/light.png" }));

const button = () => screen.getByRole("button", { name: "Continue with Google" });

function logo(): HTMLElement {
  const image = button().querySelector<HTMLElement>('[style*="background-image"]');
  if (image?.parentElement == null) {
    throw new Error("The button has no logo.");
  }

  return image.parentElement;
}

// Pins what Google's branding rules fix in each theme, and that the button keeps its full strength
// while its own sign-in runs but fades while another one does.
it("takes Google's logo for the theme, and fades only when it isn't the one at work", () => {
  themeName.mockReturnValue("light");
  const onPress = vi.fn<() => void>();
  const { rerender } = renderPage(
    <GoogleSignInButton disabled={false} busy={false} onPress={onPress} />,
  );

  expect(logo().innerHTML).toContain("light.png");
  expect(logo()).toHaveStyle({ width: "20px", height: "20px" });
  expect(button()).toHaveStyle({ borderTopColor: providerButtonColours.light.google.border });
  expect(button()).toHaveAttribute("aria-busy", "false");

  themeName.mockReturnValue("dark");
  rerender(inTheme(<GoogleSignInButton disabled busy={false} onPress={onPress} />));

  expect(logo().innerHTML).toContain("dark.png");
  expect(button()).toBeDisabled();
  const faded = Number(getComputedStyle(button()).opacity);
  expect(faded).toBeLessThan(1);

  rerender(inTheme(<GoogleSignInButton disabled busy onPress={onPress} />));

  expect(button()).toHaveAttribute("aria-busy", "true");
  expect(button()).toHaveStyle({ opacity: "1" });
});
