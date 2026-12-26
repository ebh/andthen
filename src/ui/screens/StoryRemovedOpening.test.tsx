import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { jsonResponse } from "../../client/testing/testFixtures";
import { MyStories } from "../domain-components/MyStories";
import { params } from "../testing/routerStub";
import { fakeBlocks, renderPage } from "../testing/testRender";
import { Story } from "./Story";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/storyLive", () => ({
  startStoryLive: () => ({
    setTurnEnd: () => undefined,
    stop: () => undefined,
  }),
}));

vi.setConfig({ testTimeout: 15_000 });

beforeEach(() => {
  params["storyId"] = "abc12";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const REMOVED = "This passage was removed.";
const opening = { opening: "", openingAuthorId: "u2", openingRemoved: true };
// A list of blocks that failed to load hides other writers' text, and there is none here to hide.
const failedBlocks = fakeBlocks({ status: "failed" });

function shownRemoved(): HTMLElement {
  return screen.getByRole("img", { name: REMOVED });
}

function failureToLoadBlocks(): HTMLElement | null {
  return screen.queryByText(/Couldn’t load who you’ve blocked/);
}

describe("A story whose opening was removed", () => {
  it.each([
    [
      "the join page",
      "Join this story",
      { error: "not_participant", writerNames: ["Sam"], ...opening },
    ],
    [
      "the page for a writer who left",
      "You left this story",
      { error: "left_story", displayName: "Ana", ...opening },
    ],
  ])("says so on %s", async (_page, heading, body) => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(403, body)));
    renderPage(<Story />, failedBlocks);

    expect(await screen.findByRole("heading", { name: heading })).toBeInTheDocument();
    expect(shownRemoved()).toHaveTextContent(REMOVED);
    expect(failureToLoadBlocks()).not.toBeInTheDocument();
    // No quotation marks round words that are not the story's.
    expect(screen.queryByText("“”")).not.toBeInTheDocument();
  });

  it("says so in the list of the reader's stories", () => {
    renderPage(
      <MyStories
        stories={[
          {
            id: "abc12",
            ...opening,
            holderName: "Sam",
            isMyTurn: false,
            endsAt: 1,
            writerCount: 2,
          },
        ]}
        hasMore={false}
        moreStatus="idle"
        refresh="ok"
        onShowMore={() => undefined}
      />,
      failedBlocks,
    );

    expect(shownRemoved()).toHaveTextContent(REMOVED);
    expect(failureToLoadBlocks()).not.toBeInTheDocument();
  });
});
