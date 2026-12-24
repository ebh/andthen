import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { AppleSignInButton } from "./AppleSignInButton";

const themeName = vi.hoisted(() => vi.fn<() => "light" | "dark">());

vi.mock("../../client/logic/themeName", () => ({ themeNameFor: themeName }));
// Apple's button is a native view. The stub shows what it was asked to draw.
vi.mock("expo-apple-authentication", () => ({
  AppleAuthenticationButtonStyle: { BLACK: "black", WHITE: "white" },
  AppleAuthenticationButtonType: { CONTINUE: "continue" },
  AppleAuthenticationButton: (props: {
    buttonType: string;
    buttonStyle: string;
    cornerRadius: number;
    style: { width: string; height: number };
    onPress: () => void;
  }) => (
    <div
      data-testid="apple"
      data-type={props.buttonType}
      data-colour={props.buttonStyle}
      data-corner={props.cornerRadius}
      data-width={props.style.width}
      data-height={props.style.height}
      onClick={props.onPress}
    />
  ),
}));

/** The view around Apple's button, which takes its touches while it is disabled. */
function around(): HTMLElement | null {
  return screen.getByTestId("apple").parentElement;
}

// Pins what the app decides about Apple's button, which draws itself: its colour in each theme, its
// height beside Google's, and the disabled and busy states it has no prop for. Without it the button
// could vanish into a dark page, or be pressed while another sign-in runs.
it("follows the theme and Google's height, and stands in as a disabled button", async () => {
  themeName.mockReturnValue("light");
  const onPress = vi.fn<() => void>();
  const user = userEvent.setup();
  const { rerender } = renderPage(
    <AppleSignInButton disabled={false} busy={false} height={undefined} onPress={onPress} />,
  );
  const apple = screen.getByTestId("apple");

  expect(apple).toHaveAttribute("data-type", "continue");
  expect(apple).toHaveAttribute("data-colour", "black");
  expect(apple).toHaveAttribute("data-corner", "10");
  expect(apple).toHaveAttribute("data-width", "100%");
  expect(apple).toHaveAttribute("data-height", "48");
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(around()).toHaveStyle({ opacity: "1", pointerEvents: "auto" });
  await user.click(apple);
  expect(onPress).toHaveBeenCalledOnce();

  themeName.mockReturnValue("dark");
  rerender(<AppleSignInButton disabled busy={false} height={96} onPress={onPress} />);

  expect(screen.getByTestId("apple")).toHaveAttribute("data-colour", "white");
  expect(screen.getByTestId("apple")).toHaveAttribute("data-height", "96");
  const standIn = screen.getByRole("button", { name: "Continue with Apple" });
  expect(standIn).toHaveAttribute("aria-disabled", "true");
  expect(standIn).toHaveAttribute("aria-busy", "false");
  expect(around()).toHaveStyle({ opacity: "0.35", pointerEvents: "none" });

  rerender(<AppleSignInButton disabled busy height={96} onPress={onPress} />);

  expect(screen.getByRole("button", { name: "Continue with Apple" })).toHaveAttribute(
    "aria-busy",
    "true",
  );
  expect(around()).toHaveStyle({ opacity: "1", pointerEvents: "none" });
});
