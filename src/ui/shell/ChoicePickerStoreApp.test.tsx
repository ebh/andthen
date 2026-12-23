import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { ChoicePicker } from "./ChoicePicker.native";

// The system menu only exists on a device. This stands in for it with the parts a person meets.
vi.mock("@expo/ui/swift-ui", () => ({
  Host: ({ children }: { children: ReactNode }) => children,
  RNHostView: ({ children }: { children: ReactNode }) => children,
  Menu: ({
    label,
    children,
    modifiers,
  }: {
    label: ReactNode;
    children: ReactNode;
    modifiers: { name?: string; order?: string }[];
  }) => (
    <section
      aria-label={modifiers.find(({ name }) => name !== undefined)?.name}
      data-order={modifiers.find(({ order }) => order !== undefined)?.order}
    >
      {label}
      {children}
    </section>
  ),
  Toggle: ({
    label,
    isOn,
    onIsOnChange,
  }: {
    label: string;
    isOn: boolean;
    onIsOnChange: () => void;
  }) => (
    <label>
      <input type="checkbox" checked={isOn} onChange={onIsOnChange} />
      {label}
    </label>
  ),
}));
vi.mock("@expo/ui/swift-ui/modifiers", () => ({
  accessibilityLabel: (name: string) => ({ name }),
  menuOrder: (order: string) => ({ order }),
}));

const choices = [
  { value: "all", label: "Everyone" },
  { value: "u1", label: "Ana" },
  { value: "u2", label: "Ben" },
];

function Picker() {
  const [chosen, setChosen] = useState("all");

  return (
    <ChoicePicker label="Show passages by" choices={choices} chosen={chosen} onChoose={setChosen} />
  );
}

describe("ChoicePicker in a store app", () => {
  // Pins that the menu says what is chosen, ticks only that, and keeps its own order when it has to
  // open upwards.
  it("takes a choice from a menu, then another", async () => {
    renderPage(<Picker />);
    const user = userEvent.setup();
    const menu = screen.getByRole("region", { name: "Show passages by, Everyone" });
    expect(menu).toHaveAttribute("data-order", "fixed");

    await user.click(screen.getByRole("checkbox", { name: "Ben" }));

    expect(screen.getByRole("region", { name: "Show passages by, Ben" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Ben" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Everyone" })).not.toBeChecked();
    await user.click(screen.getByRole("checkbox", { name: "Everyone" }));
    expect(screen.getByRole("region", { name: "Show passages by, Everyone" })).toBeInTheDocument();
  });

  // Pins that a value with no choice of its own leaves the menu named for what it filters.
  it("names only what it picks when nothing listed is chosen", () => {
    renderPage(
      <ChoicePicker
        label="Show passages by"
        choices={choices}
        chosen="gone"
        onChoose={() => undefined}
      />,
    );

    expect(screen.getByRole("region", { name: "Show passages by," })).toBeInTheDocument();
  });
});
