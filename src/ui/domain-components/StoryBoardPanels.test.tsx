import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ME,
  OTHER,
  THIRD,
  jsonResponse,
  passageBy,
  storyView,
  userIdOf,
} from "../../client/testing/testFixtures";
import { announcement } from "../../client/platform/platformAnnounce";
import type { StoryView } from "../../shared/api";
import { fakeBlocks, renderPage, scrollingElement } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { StoryBoard } from "./StoryBoard";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/lastReadPassage", () => ({
  lastReadPassage: { reach: () => undefined },
}));

vi.setConfig({ testTimeout: 15_000 });

// A block re-measures the passages, which jsdom cannot do without the fonts this stubs.
beforeEach(() => {
  setViewport(0, 0);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  setViewport(0, 0);
});

const passages = [
  passageBy(OTHER, "c1", "The lamp went out."),
  passageBy(THIRD, "c2", "Nobody moved."),
  passageBy(OTHER, "c3", "Then a knock."),
  passageBy(ME, "c4", "I opened the door."),
];
const theirTurn: StoryView = {
  ...storyView({ participants: [ME, OTHER, THIRD], holderId: OTHER, lastWriterId: ME }),
  passages,
};
const myTurn: StoryView = {
  ...storyView({ participants: [ME, OTHER, THIRD], holderId: ME, lastWriterId: OTHER }),
  passages: passages.slice(0, 3),
};

describe("StoryBoard's sheet on a phone", () => {
  // Pins the way through the sheet and back: the details, who wrote what, and the questions asked
  // from it. Without it a cancelled question would drop the reader out of the sheet.
  it("goes from the story's details to who wrote what and back, keeping its place", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const change = vi.fn<() => Promise<{ type: "done" }>>().mockResolvedValue({ type: "done" });
    renderPage(board(theirTurn), fakeBlocks({ change }));
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    const open = vi.spyOn(window, "open").mockReturnValue(null);

    const sheet = await openDetails(user);
    expect(within(sheet).getByRole("heading", { name: "The story" })).toBeInTheDocument();
    expect(sheet).toHaveTextContent("Anyone with the link can join");
    await user.click(within(sheet).getByRole("button", { name: /Copy invite link/ }));
    // The page's own line is behind the sheet, where no screen reader hears it.
    await waitFor(() => {
      expect(within(sheet).getByRole("status")).toHaveTextContent("Link copied.");
    });
    expect(writeText).toHaveBeenCalledOnce();
    await user.click(within(sheet).getByRole("button", { name: /Questions or feedback\?/ }));
    expect(open.mock.calls[0]?.[0]).toBe("mailto:support@andthen.page");

    await user.click(within(sheet).getByRole("button", { name: "Who wrote what" }));
    const list = screen.getByRole("dialog");
    expect(within(list).getByRole("heading", { name: "Who wrote what" })).toBeInTheDocument();
    await user.click(within(list).getByRole("button", { name: "Kim" }));
    expect(within(list).queryByText("The lamp went out.")).not.toBeInTheDocument();
    await user.click(within(list).getByRole("button", { name: "Block Kim" }));
    expect(change).toHaveBeenCalledExactlyOnceWith("block", userIdOf(THIRD));
    await waitFor(() => {
      expect(within(list).getByRole("status")).toHaveTextContent("Blocked Kim. They aren’t told.");
    });
    await user.click(within(list).getByRole("button", { name: "Back to the story’s details" }));
    expect(screen.getByRole("heading", { name: "The story" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Skip .?Sam.?’s turn$/ }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }),
    );
    expect(await screen.findByRole("heading", { name: "The story" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Leave story" }));
    const question = await screen.findByRole("alertdialog");
    expect(question).not.toHaveTextContent("The turn passes");
    await user.click(within(question).getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("heading", { name: "The story" })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("follows a row, or a way to the start, by closing the sheet", async () => {
    renderPage(board(theirTurn));
    const user = userEvent.setup();

    await user.click(
      within(await openDetails(user)).getByRole("button", { name: "Who wrote what" }),
    );
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: /Nobody moved\./ }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("group", { name: "Who wrote this" })).toHaveTextContent("Kim");

    await user.click(
      within(await openDetails(user)).getByRole("button", { name: "Go to the start" }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  // Pins that those who left are listed, and that a skip with no answer says so on the page.
  it("lists those who left, and says when a skip did not get through", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError("offline")));
    const gone = { ...theirTurn, passages: [passageBy("p-gone", "c0", "I left."), ...passages] };
    renderPage(board(gone), fakeBlocks({ blocked: [{ id: "b", blockedUserId: "u-p-gone" }] }));
    const user = userEvent.setup();

    const sheet = await openDetails(user);
    expect(within(sheet).getByRole("group", { name: "Left the story" })).toHaveTextContent(
      "p-goneBlocked by you",
    );
    await user.click(within(sheet).getByRole("button", { name: /^Skip/ }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: /^Skip/ }),
    );

    expect(await screen.findAllByText(/Can’t reach the server/)).not.toHaveLength(0);
  });

  // Pins a phone writer's suggestions: asked for in a sheet that shows what they had, and the
  // field is theirs again when it closes.
  it("offers suggestions in the sheet, and goes back to the field", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(500, { error: "internal_error" }))
        .mockResolvedValueOnce(jsonResponse(200, { suggestions: ["One.", "Two.", "Three."] })),
    );
    renderPage(board(myTurn));
    const user = userEvent.setup();
    const field = screen.getByLabelText("Your passage");
    await user.type(field, "My words");

    await user.click(screen.getByRole("button", { name: "Suggest" }));
    const sheet = await screen.findByRole("dialog");
    expect(await within(sheet).findByRole("alert")).toBeInTheDocument();
    await user.click(within(sheet).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "One." })).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("You wroteMy words");
    expect(screen.getByRole("dialog")).toHaveTextContent("Picking one replaces your words.");
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Close suggestions" }),
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(field).toHaveFocus();
    });
    expect(field).toHaveValue("My words");
  });

  it("says what picking a suggestion does when nothing is written yet", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, { suggestions: ["One.", "Two.", "Three."] })),
    );
    renderPage(board(myTurn));
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Your passage"));

    await user.click(screen.getByRole("button", { name: "Suggest" }));

    expect(await screen.findByRole("button", { name: "One." })).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("Pick one to start your passage.");
    expect(screen.getByRole("dialog")).not.toHaveTextContent("You wrote");
  });

  // Pins the bar that names a passage's author: it goes by its button, by Escape, by a second
  // press on the passage and by starting to write.
  it("names a passage's author until the reader moves on", async () => {
    const change = vi.fn<() => Promise<{ type: "done" }>>().mockResolvedValue({ type: "done" });
    renderPage(board(myTurn), fakeBlocks({ change }));
    const user = userEvent.setup();
    const passage = screen.getByText("Nobody moved.");

    await user.click(passage);
    expect(authorBar()).toHaveTextContent("Kim");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(authorBar()).not.toBeInTheDocument();
    await user.click(passage);
    await user.click(passage);
    expect(authorBar()).not.toBeInTheDocument();
    await user.click(passage);
    await user.keyboard("{Escape}");
    expect(authorBar()).not.toBeInTheDocument();
    await user.click(passage);
    await user.click(screen.getByRole("button", { name: "More for Kim" }));
    await user.click(await screen.findByRole("menuitem", { name: "Block Kim" }));
    expect(change).toHaveBeenCalledExactlyOnceWith("block", userIdOf(THIRD));
    expect(authorBar()).not.toBeInTheDocument();

    await user.click(passage);
    await user.click(screen.getByLabelText("Your passage"));
    expect(authorBar()).not.toBeInTheDocument();
  });

  it("says the reader wrote their own passage, and offers no block on it", async () => {
    renderPage(board(theirTurn));
    const user = userEvent.setup();

    await user.click(screen.getByText("I opened the door."));

    expect(screen.getByRole("group", { name: "Who wrote this" })).toHaveTextContent(
      "You wrote this",
    );
    expect(screen.queryByRole("button", { name: /^More/ })).not.toBeInTheDocument();
  });

  it("shows an ellipsis while it asks whether an author is blocked", () => {
    renderPage(board(theirTurn), fakeBlocks({ status: "loading", vouchesFor: () => false }));

    expect(screen.queryByText("The lamp went out.")).not.toBeInTheDocument();
    expect(screen.getByText("I opened the door.")).toBeInTheDocument();
  });

  it("shows a blocked author's passage once asked for", async () => {
    renderPage(
      board(theirTurn),
      fakeBlocks({ blocked: [{ id: "b1", blockedUserId: userIdOf(THIRD) }] }),
    );

    await userEvent.setup().click(screen.getByRole("button", { name: /Kim/ }));

    expect(screen.getByText("Nobody moved.")).toHaveFocus();
  });
});

describe("StoryBoard's panel on a small tablet", () => {
  it("opens over the story, and gives focus back where it came from", async () => {
    setViewport(800, 900);
    renderPage(board(theirTurn));
    const user = userEvent.setup();

    await user.click(turnBar());
    expect(screen.getByRole("heading", { name: "The story" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.queryByRole("heading", { name: "The story" })).not.toBeInTheDocument();
    expect(turnBar()).toHaveFocus();
  });

  // Pins that on a tablet the tools sit under the field, with suggestions below them.
  it("keeps the writing tools and suggestions in the page", async () => {
    setViewport(800, 900);
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, { suggestions: ["One.", "Two.", "Three."] })),
    );
    renderPage(board(myTurn));
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Your passage"));

    await user.click(screen.getByRole("button", { name: "Suggest" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "One." })).toBeInTheDocument();
    expect(announcement.getSnapshot()).toBe("3 suggestions");
    await user.click(screen.getByRole("button", { name: "Close suggestions" }));
    expect(screen.queryByRole("button", { name: "One." })).not.toBeInTheDocument();
  });

  // Pins that a browser's keyboard, which takes height only from what is visible, moves a tablet's
  // writing tools to the bar above it. Left in the page, they and the draft can sit out of view.
  it("puts the tools in the bar when a browser's keyboard leaves it too short", async () => {
    setViewport(834, 1210);
    renderPage(board(myTurn));
    await userEvent.setup().click(screen.getByLabelText("Your passage"));
    const suggest = { name: "Suggest" };
    expect(scrollingElement()).toContainElement(screen.getByRole("button", suggest));

    vi.stubGlobal("visualViewport", { width: 834, height: 460, scale: 1 });
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });

    expect(scrollingElement()).not.toContainElement(screen.getByRole("button", suggest));
    vi.unstubAllGlobals();
  });

  // Pins that "Suggest" above a browser's keyboard ends on the suggestions' heading, which reaches
  // the page only as the keyboard closes, and that no other closing of it moves focus there.
  it("takes focus to suggestions once the keyboard has closed, that once", async () => {
    const { field, user } = await suggestAboveKeyboard();

    showKeyboard(1210);

    expect(suggestionsHeading()).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Close suggestions" })).toHaveFocus();

    await user.click(field);
    showKeyboard(460);
    act(() => {
      field.blur();
    });
    showKeyboard(1210);
    expect(suggestionsHeading()).not.toHaveFocus();
  });

  it("leaves focus in the field a writer has gone back to before the keyboard closed", async () => {
    const { field, user } = await suggestAboveKeyboard();
    await user.click(field);

    showKeyboard(1210);

    expect(field).toHaveFocus();
  });

  it("leaves focus alone when the keyboard closes over suggestions asked for in the page", async () => {
    const { field, user } = openStory();
    await user.click(field);
    await user.click(screen.getByRole("button", { name: "Suggest" }));
    act(() => {
      field.blur();
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    });

    showKeyboard(460);
    showKeyboard(1210);

    expect(suggestionsHeading()).not.toHaveFocus();
  });
});

function openStory() {
  setViewport(834, 1210);
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, { suggestions: ["One."] })),
  );
  renderPage(board(myTurn));
  const user = userEvent.setup();
  const field = screen.getByLabelText("Your passage");

  return { field, user };
}

async function suggestAboveKeyboard() {
  const { field, user } = openStory();
  await user.click(field);
  showKeyboard(460);
  await user.click(screen.getByRole("button", { name: "Suggest" }));

  return { field, user };
}

function suggestionsHeading(): HTMLElement {
  return screen.getByRole("heading", { name: "Suggestions" });
}

/** A browser's keyboard takes height from what is visible and from nothing else. */
function showKeyboard(leaves: number): void {
  vi.stubGlobal("visualViewport", { width: 834, height: leaves, scale: 1 });
  act(() => {
    window.dispatchEvent(new Event("resize"));
  });
}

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

function authorBar(): HTMLElement | null {
  return screen.queryByRole("group", { name: "Who wrote this" });
}

function turnBar(): HTMLElement {
  return screen.getByRole("button", { name: /Story details$/ });
}

async function openDetails(user: ReturnType<typeof userEvent.setup>) {
  await user.click(turnBar());

  return screen.findByRole("dialog");
}
