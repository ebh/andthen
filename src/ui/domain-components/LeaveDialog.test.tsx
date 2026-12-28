import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ME, OTHER, THIRD, storyView } from "../../client/testing/testFixtures";
import type { StoryView } from "../../shared/api";
import { inTheme, renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { StoryBoard } from "./StoryBoard";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/lastReadPassage", () => ({
  lastReadPassage: { reach: () => undefined },
}));

vi.setConfig({ testTimeout: 15_000 });

beforeEach(() => {
  setViewport(1280, 900);
});

afterEach(() => {
  window.localStorage.clear();
  setViewport(0, 0);
});

const samIsNext = storyView({
  participants: [ME, OTHER, THIRD],
  holderId: ME,
  lastWriterId: THIRD,
});
const kimIsNext = storyView({ participants: [ME, THIRD], holderId: ME, lastWriterId: OTHER });
const samsTurn = storyView({ participants: [ME, OTHER, THIRD], holderId: OTHER, lastWriterId: ME });

// Pins that what the question says about the turn is true when it is read, however long it is open.
it("stays open when the turn changes, and says what leaving would do now", async () => {
  const { rerender } = renderPage(board(samIsNext));
  await userEvent.setup().click(screen.getByRole("button", { name: "Leave story" }));
  const question = await screen.findByRole("alertdialog");
  expect(question).toHaveTextContent(/The turn passes to .?Sam/);

  rerender(inTheme(board(samsTurn)));
  expect(question).toBeInTheDocument();
  expect(question).not.toHaveTextContent(/The turn passes/);

  rerender(inTheme(board(kimIsNext)));
  expect(question).toHaveTextContent(/The turn passes to .?Kim/);
  expect(within(question).getByRole("button", { name: "Leave story" })).toBeEnabled();

  // A phone's buttons share the line. A phone on its side is as wide as a tablet, and is a phone too.
  const cancel = within(question).getByRole("button", { name: "Cancel" });
  act(() => {
    setViewport(844, 390);
  });
  expect(cancel).toHaveStyle({ flexGrow: "1" });
  act(() => {
    setViewport(834, 1210);
  });
  expect(cancel).not.toHaveStyle({ flexGrow: "1" });
});

function board(view: StoryView) {
  return (
    <StoryBoard
      onAnsweredLate={() => undefined}
      storyId="abc12"
      view={view}
      refreshFailed={false}
      refetch={() => undefined}
    />
  );
}
