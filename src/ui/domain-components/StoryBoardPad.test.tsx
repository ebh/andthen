import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ME, OTHER, THIRD, passageBy, storyView } from "../../client/testing/testFixtures";
import { fakeBlocks, renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { StoryBoard } from "./StoryBoard";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/lastReadPassage", () => ({
  lastReadPassage: { reach: () => undefined },
}));

vi.setConfig({ testTimeout: 15_000 });

beforeEach(() => {
  setViewport(820, 1100);
});

afterEach(() => {
  window.localStorage.clear();
  setViewport(0, 0);
});

// Pins that a keyboard user keeps their place in the panel. The button that changes what it shows
// goes with what it showed, and focus was left on the page behind.
it("moves focus with what a tablet's panel shows, and back to its button once closed", async () => {
  const view = {
    ...storyView({ participants: [ME, OTHER, THIRD], holderId: OTHER, lastWriterId: ME }),
    passages: [OTHER, THIRD, ME].map((id, index) => passageBy(id, `c${index.toString()}`, "Then.")),
  };
  renderPage(
    <StoryBoard
      onAnsweredLate={() => undefined}
      storyId="abc12"
      view={view}
      refreshFailed={false}
      refetch={() => undefined}
    />,
    fakeBlocks(),
  );
  const user = userEvent.setup();
  const opener = screen.getByRole("button", { name: /Story details$/ });
  await user.click(opener);
  expect(await screen.findByRole("heading", { name: "The story" })).toHaveFocus();

  await user.click(screen.getByRole("button", { name: "Who wrote what" }));
  expect(screen.getByRole("heading", { name: "Who wrote what" })).toHaveFocus();

  await user.click(screen.getByRole("button", { name: "Back to the story’s details" }));
  expect(screen.getByRole("heading", { name: "The story" })).toHaveFocus();

  await user.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => {
    expect(opener).toHaveFocus();
  });
});
