// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { SuggestionsState } from "../../client/logic/suggestions";
import { renderPage } from "../testing/testRender";
import { SuggestionsSheet } from "./SuggestionsSheet";

function renderSheet(state: SuggestionsState, onPick = vi.fn<(text: string) => void>()) {
  renderPage(<SuggestionsSheet state={state} onPick={onPick} onClose={vi.fn<() => void>()} />);

  return onPick;
}

const hint = "Pick one to start your passage. You can change it before you add it.";

describe("SuggestionsSheet", () => {
  it("says it is suggesting, and shows nothing to pick, while loading", () => {
    renderSheet({ type: "loading" });

    expect(screen.getByRole("heading", { name: "Suggestions" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Suggesting…");
    expect(screen.queryByRole("list", { name: "Suggestions" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows why it failed, and nothing to pick", () => {
    renderSheet({ type: "failed", message: "Suggestions aren’t available right now." });

    expect(screen.getByRole("alert")).toHaveTextContent("Suggestions aren’t available right now.");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.queryByRole("list", { name: "Suggestions" })).not.toBeInTheDocument();
  });

  it("lists each suggestion and hands the picked one over", async () => {
    const onPick = renderSheet({ type: "shown", suggestions: ["One.", "Two.", "Three."] });

    expect(screen.getByRole("status")).toHaveTextContent(hint);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    await userEvent.setup().click(screen.getByRole("button", { name: "Two." }));
    expect(onPick).toHaveBeenCalledExactlyOnceWith("Two.");
  });

  it("says nothing before anything is asked", () => {
    renderSheet({ type: "idle" });

    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
