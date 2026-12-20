// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { SettingsButton as NativeSettingsButton } from "./SettingsButton.native";

vi.mock("expo-router", () => {
  const Toolbar = Object.assign(
    ({ placement, children }: { placement: string; children: ReactNode }) => (
      <div data-placement={placement}>{children}</div>
    ),
    {
      Button: ({
        icon,
        accessibilityLabel,
        onPress,
      }: {
        icon: string;
        accessibilityLabel: string;
        onPress: () => void;
      }) => (
        <button type="button" data-icon={icon} aria-label={accessibilityLabel} onClick={onPress} />
      ),
    },
  );

  return { Stack: { Toolbar } };
});

describe("the settings button in a store app", () => {
  it("is the native header's right-hand gear, named Settings", async () => {
    const onPress = vi.fn<() => void>();
    const { container } = render(<NativeSettingsButton onPress={onPress} />);

    expect(container.querySelector("[data-placement]")).toHaveAttribute("data-placement", "right");
    const gear = screen.getByRole("button", { name: "Settings" });
    expect(gear).toHaveAttribute("data-icon", "gearshape");
    await userEvent.setup().click(gear);
    expect(onPress).toHaveBeenCalledOnce();
  });
});
