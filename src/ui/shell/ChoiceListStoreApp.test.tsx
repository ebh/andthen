import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { ChoiceList } from "./ChoiceList.native";

interface Modifier {
  name?: string;
  selected?: boolean;
  hidden?: boolean;
  hint?: string;
}

// The system's own rows only exist on a device. This stands in for them with the parts a person meets.
vi.mock("@expo/ui/swift-ui", () => ({
  Host: ({ children }: { children: ReactNode }) => children,
  VStack: ({ children }: { children: ReactNode }) => children,
  HStack: ({ children }: { children: ReactNode }) => children,
  Text: ({ children }: { children: ReactNode }) => children,
  Spacer: () => null,
  Divider: () => null,
  Image: ({ modifiers }: { modifiers: Modifier[] }) =>
    modifiers.some(({ hidden }) => hidden === true) ? null : "✓",
  Button: ({
    onPress,
    modifiers,
    children,
  }: {
    onPress: () => void;
    modifiers: Modifier[];
    children: ReactNode;
  }) => (
    <button
      type="button"
      aria-label={modifiers.find(({ name }) => name !== undefined)?.name}
      aria-current={modifiers.some(({ selected }) => selected === true)}
      aria-description={modifiers.find(({ hint }) => hint !== undefined)?.hint}
      onClick={onPress}
    >
      {children}
    </button>
  ),
}));
vi.mock("@expo/ui/swift-ui/modifiers", () => ({
  accessibilityAddTraits: (traits: string[]) => ({ selected: traits.includes("isSelected") }),
  accessibilityHidden: () => ({}),
  accessibilityHint: (hint: string) => ({ hint }),
  accessibilityLabel: (name: string) => ({ name }),
  buttonStyle: () => ({}),
  contentShape: () => ({}),
  font: () => ({}),
  foregroundStyle: () => ({}),
  frame: () => ({}),
  hidden: (isHidden: boolean) => ({ hidden: isHidden }),
  multilineTextAlignment: () => ({}),
  padding: () => ({}),
  shapes: { rectangle: () => ({}) },
}));

const choices = [
  { value: "one", label: "This story only" },
  { value: "all", label: "All my stories", note: "Past ones too." },
];

function Choices() {
  const [chosen, setChosen] = useState("one");

  return <ChoiceList label="Use it in" choices={choices} chosen={chosen} onChoose={setChosen} />;
}

// Pins that the chosen row is the one with the tick, for the eye and for a screen reader, and that a
// row's note is both shown and heard.
it("ticks the chosen row and moves the tick with a press", async () => {
  renderPage(<Choices />);
  const one = screen.getByRole("button", { name: "This story only" });
  const all = screen.getByRole("button", { name: "All my stories" });

  expect(screen.getByText("Use it in")).toBeInTheDocument();
  expect(one).toHaveTextContent("✓");
  expect(one).toHaveAttribute("aria-current", "true");
  expect(all).not.toHaveTextContent("✓");
  expect(all).toHaveTextContent("Past ones too.");
  expect(all).toHaveAttribute("aria-description", "Past ones too.");

  await userEvent.setup().click(all);

  expect(one).not.toHaveTextContent("✓");
  expect(one).toHaveAttribute("aria-current", "false");
  expect(all).toHaveTextContent("✓");
  expect(all).toHaveAttribute("aria-current", "true");
});
