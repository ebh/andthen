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
