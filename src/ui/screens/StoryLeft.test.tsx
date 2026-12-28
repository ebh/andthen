import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ME,
  OTHER,
  jsonResponse,
  noContentResponse,
  storyView,
} from "../../client/testing/testFixtures";
import { params } from "../testing/routerStub";
import { renderPage, answerableQuestion } from "../testing/testRender";
import { Story } from "./Story";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/storyLive", () => ({
  startStoryLive: () => ({ setTurnEnd: () => undefined, stop: () => undefined }),
}));

vi.setConfig({ testTimeout: 15_000 });

beforeEach(() => {
  params["storyId"] = "abc12";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const view = storyView({ participants: [ME, OTHER], holderId: ME, lastWriterId: OTHER });
const LEFT = {
  error: "left_story",
  displayName: "Ana",
  opening: "The bell rang once.",
  openingAuthorId: "u2",
};

describe("Story, for a writer who leaves it while it is open", () => {
  // Pins that leaving keeps the writer on the story, with a way straight back in.
  it("says they left and lets them rejoin", async () => {
    const rejoining = Promise.withResolvers<Response>();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, view))
      .mockResolvedValueOnce(noContentResponse())
      .mockResolvedValueOnce(jsonResponse(403, LEFT))
      .mockReturnValueOnce(rejoining.promise)
      .mockResolvedValueOnce(noContentResponse())
      .mockResolvedValue(jsonResponse(200, view));
    vi.stubGlobal("fetch", fetchMock);
    renderPage(<Story />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /Story details$/ }));
    await user.click(screen.getByRole("button", { name: "Leave story" }));
    await user.click(
      within(await answerableQuestion()).getByRole("button", { name: "Leave story" }),
    );

    // The page they were on has gone, so its place on the page and its news are this heading.
    expect(await screen.findByRole("heading", { name: "You left this story" })).toHaveFocus();
    expect(screen.getByText(/^Any passages you added stay in it under your name\./)).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Rejoin as Ana" }));
    expect(await screen.findByRole("button", { name: "Rejoining…" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
    await act(async () => {
      rejoining.resolve(jsonResponse(409, { error: "stale_turn" }));
      await rejoining.promise;
    });
    expect(await screen.findByText(/The story just changed/)).toHaveAttribute("role", "alert");

    await user.click(screen.getByRole("button", { name: "Rejoin as Ana" }));
    expect(await screen.findByRole("region", { name: "The story so far" })).toBeInTheDocument();
  });
});
