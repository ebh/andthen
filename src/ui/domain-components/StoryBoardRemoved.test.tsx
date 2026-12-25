import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ME,
  OTHER,
  THIRD,
  passageBy,
  storyView,
  userIdOf,
} from "../../client/testing/testFixtures";
import { pieceId } from "../../client/logic/pieceId";
import type { StoryView } from "../../shared/api";
import { fakeBlocks, inTheme, renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { StoryBoard } from "./StoryBoard";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/lastReadPassage", () => ({
  lastReadPassage: { reach: () => undefined },
}));

vi.setConfig({ testTimeout: 15_000 });

beforeEach(() => {
  setViewport(0, 0);
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  setViewport(0, 0);
});

const REMOVED = "This passage was removed.";

const before: StoryView = {
  ...storyView({
    participants: [ME, OTHER, THIRD],
    holderId: OTHER,
    lastWriterId: ME,
  }),
  passages: [
    passageBy(OTHER, "c1", "The lamp went out."),
    passageBy(THIRD, "c2", "Nobody moved."),
    passageBy(ME, "c3", "I opened the door."),
  ],
};
// The Worker sends a removed passage without its text, and the turn is as it was.
const after: StoryView = {
  ...before,
  passages: before.passages.map((passage) =>
    passage.id === "c1" ? { ...passage, text: "", removed: true } : passage,
  ),
};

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

function story() {
  return screen.getByRole("region", { name: "The story so far" });
}

function onPage(passageId: string): HTMLElement {
  const found = document.getElementById(pieceId(passageId));
  if (found === null) {
    throw new Error("The passage is not on the page.");
  }

  return found;
}

describe("StoryBoard, for a removed passage", () => {
  // Pins that a reload which changes nothing but the removal redraws the passage.
  it("takes the text's place when the story is loaded again", () => {
    const { rerender } = renderPage(board(before));

    rerender(inTheme(board(after)));

    expect(within(story()).queryByText("The lamp went out.")).not.toBeInTheDocument();
    expect(within(story()).getByRole("img", { name: REMOVED })).toHaveTextContent(REMOVED);
    expect(within(story()).getByText("Nobody moved.")).toBeInTheDocument();
  });

  // Pins that removal wins over a block: nothing is left to show by pressing.
  it("says it was removed even when its writer is blocked", () => {
    renderPage(
      board(after),
      fakeBlocks({ blocked: [{ id: "b1", blockedUserId: userIdOf(OTHER) }] }),
    );

    expect(within(story()).getByRole("img", { name: REMOVED })).toBeInTheDocument();
    expect(within(story()).queryByRole("button")).not.toBeInTheDocument();
  });

  // Pins that the passage jumped to from the list can be found on the page.
  it("is highlighted like any other once picked", async () => {
    renderPage(board(after));
    const user = userEvent.setup();
    const unlit = getComputedStyle(onPage("c1")).backgroundColor;

    await user.click(screen.getByRole("button", { name: /Story details$/ }));
    await user.click(await screen.findByRole("button", { name: "Who wrote what" }));
    await user.click(await screen.findByRole("button", { name: /This passage was removed\./ }));

    expect(onPage("c1")).not.toHaveStyle({ backgroundColor: unlit });
  });

  // Pins that words typed after a send that failed are never taken for a passage since removed.
  it("keeps what was changed after a failed send when a removed passage of one's own arrives", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline")));
    const mine: StoryView = {
      ...storyView({ participants: [ME, OTHER, THIRD], holderId: ME, lastWriterId: OTHER }),
      passages: before.passages,
    };
    const { rerender } = renderPage(board(mine));
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Your passage"), "Then it rained.");
    await user.click(screen.getByRole("button", { name: "Add to the story" }));
    await screen.findByRole("alert");
    await user.type(screen.getByLabelText("Your passage"), " Hard.");
    rerender(
      inTheme(
        board({
          ...mine,
          passages: [...mine.passages, { ...passageBy(ME, "c4", ""), removed: true }],
        }),
      ),
    );

    expect(screen.getByLabelText("Your passage")).toHaveValue("Then it rained. Hard.");
  });

  it("says it in the list of who wrote what, and still offers to block the writer", async () => {
    renderPage(board(after));
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: /Story details$/ }));
    await user.click(await screen.findByRole("button", { name: "Who wrote what" }));
    await user.click(await screen.findByRole("button", { name: /This passage was removed\./ }));

    const bar = screen.getByRole("group", { name: "Who wrote this" });
    await user.click(within(bar).getByRole("button", { name: "More for Sam" }));
    expect(await screen.findByRole("menuitem", { name: "Block Sam" })).toBeInTheDocument();
  });
});
