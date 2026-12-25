import { screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { renderPage } from "../testing/testRender";
import { SuggestionList } from "./SuggestionList";

// Pins that nothing is offered, not even the line about picking one, until suggestions are asked for.
it("shows nothing before suggestions are asked for", () => {
  renderPage(
    <SuggestionList
      state={{ type: "idle" }}
      draft="A knock."
      inSheet
      onPick={() => undefined}
      onRetry={() => undefined}
    />,
  );

  expect(screen.queryByText(/Pick/)).not.toBeInTheDocument();
  expect(screen.queryByRole("list", { name: "Suggestions" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

// The content filter can drop a suggestion, so the list takes fewer than three.
it.each([[["A knock."]], [["A knock.", "A bell."]]])("lists %j", (suggestions) => {
  renderPage(
    <SuggestionList
      state={{ type: "shown", suggestions }}
      draft=""
      inSheet
      onPick={() => undefined}
      onRetry={() => undefined}
    />,
  );

  expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(suggestions);
});

// Pins that a list of one offers no choice between them, and says nothing of any that were dropped.
it.each([
  ["", "Use this to start your passage. You can change it before you add it."],
  ["A knock.", "Using this replaces your words. You can bring them back."],
])("words a single suggestion for one, over the draft %j", (draft, line) => {
  renderPage(
    <SuggestionList
      state={{ type: "shown", suggestions: ["A bell."] }}
      draft={draft}
      inSheet={false}
      onPick={() => undefined}
      onRetry={() => undefined}
    />,
  );

  expect(screen.getByText(line)).toBeInTheDocument();
});
