import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ME,
  OTHER,
  THIRD,
  jsonResponse,
  noContentResponse,
  passageBy,
  storyView,
  userIdOf,
} from "../../client/testing/testFixtures";
import type { BlockAction } from "../../client/logic/blocks";
import { announcement } from "../../client/platform/platformAnnounce";
import type { StoryView } from "../../shared/api";
import {
  holderOf,
  fakeBlocks,
  inTheme,
  renderPage,
  answerableQuestion,
} from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { StoryBoard } from "./StoryBoard";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/lastReadPassage", () => ({
  lastReadPassage: { reach: () => undefined },
}));

vi.setConfig({ testTimeout: 15_000 });

const BESIDE = 1700;
const INSTEAD = 1440;
const OVER = 1100;

beforeEach(() => {
  setViewport(BESIDE, 900);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  setViewport(0, 0);
});

const base = storyView({ participants: [ME, OTHER, THIRD], holderId: OTHER, lastWriterId: ME });
const view: StoryView = {
  ...base,
  passages: [
    passageBy(OTHER, "c1", "The lamp went out."),
    passageBy(THIRD, "c2", "Nobody moved."),
    passageBy(ME, "c3", "Then a knock."),
  ],
};

describe("StoryBoard on a desk", () => {
  // Pins the rail: whose turn it is, the order, and what a person can do from it.
  it("shows the turn beside the story, and invites, skips and leaves from there", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(noContentResponse())
      .mockResolvedValueOnce(noContentResponse());
    vi.stubGlobal("fetch", fetchMock);
    // Sets up the clipboard the spy below stands in for.
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const { refetch } = renderDesk(view, {
      blocked: [{ id: "b1", blockedUserId: userIdOf(THIRD) }],
    });
    const rail = screen.getByRole("complementary", { name: "About this story" });

    expect(within(rail).getByRole("heading", { name: "It’s Sam’s turn" })).toBeInTheDocument();
    expect(within(rail).getByText(/left$/)).toBeInTheDocument();
    expect(within(rail).getByRole("link", { name: "Your stories" })).toHaveAttribute("href", "/");
    const order = within(rail).getByRole("list", { name: "Turn order" });
    expect(
      within(order)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["SSam", "KKimBlocked by younext", "MMeyou"]);
    expect(screen.queryByRole("button", { name: /Story details$/ })).not.toBeInTheDocument();

    await user.click(within(rail).getByRole("button", { name: "Copy invite link" }));
    expect(await screen.findAllByText("Link copied.")).not.toHaveLength(0);
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/abc12`);

    await user.click(within(rail).getByRole("button", { name: "Questions or feedback?" }));
    expect(open.mock.calls[0]?.[0]).toBe("mailto:support@andthen.page");

    await user.click(within(rail).getByRole("button", { name: "Skip this turn" }));
    await user.click(within(await answerableQuestion()).getByRole("button", { name: /^Skip/ }));
    await waitFor(() => {
      expect(refetch).toHaveBeenCalledOnce();
    });
    expect(announcement.getSnapshot()).toBe("Skipped. It’s Kim’s turn.");
    await waitFor(() => {
      expect(within(rail).getByRole("heading", { name: "It’s Sam’s turn" })).toHaveFocus();
    });

    await user.click(within(rail).getByRole("button", { name: "Leave story" }));
    const question = await answerableQuestion("Leave this story?");
    await user.click(within(question).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("says a skip gave the reader the turn", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValueOnce(noContentResponse()));
    const waiting = storyView({ participants: [ME, OTHER], holderId: OTHER, lastWriterId: OTHER });
    renderDesk(waiting);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Skip this turn" }));
    await user.click(within(await answerableQuestion()).getByRole("button", { name: /^Skip/ }));

    await waitFor(() => {
      expect(announcement.getSnapshot()).toBe("Skipped. It’s your turn.");
    });
  });

  // Pins a long list of writers: the first seven, the rest on request, and those who left.
  it("folds a long turn order and lists those who left", async () => {
    const crowd = Array.from({ length: 9 }, (_, index) => `p-${index.toString()}`);
    const many = storyView({ participants: [ME, ...crowd], holderId: ME, lastWriterId: ME });
    renderDesk(
      { ...many, passages: [passageBy("p-gone", "c0", "I was here."), ...many.passages] },
      { blocked: [{ id: "b1", blockedUserId: userIdOf("p-gone") }] },
    );
    const user = userEvent.setup();
    const order = screen.getByRole("list", { name: "Turn order" });

    expect(within(order).getAllByRole("listitem")).toHaveLength(7);
    await user.click(screen.getByRole("button", { name: "Show all 10" }));
    expect(within(order).getAllByRole("listitem")).toHaveLength(10);
    await user.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(within(order).getAllByRole("listitem")).toHaveLength(7);

    const left = screen.getByRole("list", { name: "Left the story" });
    expect(left).toHaveTextContent("p-goneBlocked by you");
  });

  it.each([
    { passages: 1, toStart: false },
    { passages: 3, toStart: false },
    { passages: 4, toStart: true },
  ])("offers ways around a story of $passages passages that are worth having", (story) => {
    const passages = Array.from({ length: story.passages }, (_, index) =>
      passageBy(OTHER, `c${index.toString()}`, `Line ${index.toString()}.`),
    );
    renderDesk({ ...base, passages });

    expect(screen.getByRole("button", { name: "Who wrote what" })).toBeInTheDocument();
    expect(screen.queryAllByRole("button", { name: "Go to the start" })).toHaveLength(
      story.toStart ? 1 : 0,
    );
  });

  // Pins the margin: each name says which passage it is, a press says when and offers a block,
  // and the arrow keys walk the names, with one of them in the tab order.
  it("names each passage in the margin, and blocks from there with a way back", async () => {
    const changes = changeLog();
    renderDesk(view, { change: changes.change });
    const user = userEvent.setup();
    const sam = screen.getByRole("button", { name: "Sam, passage 1" });
    const kim = screen.getByRole("button", { name: "Kim, passage 2" });
    const me = screen.getByRole("button", { name: "Me, passage 3" });

    expect([sam, kim, me].map((name) => name.getAttribute("tabindex"))).toEqual(["-1", "-1", "0"]);
    me.focus();
    await user.keyboard("{ArrowUp}");
    expect(kim).toHaveFocus();
    expect(kim).toHaveAttribute("tabindex", "0");
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(sam).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(kim).toHaveFocus();

    await user.click(me);
    expect(me).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/You wrote this/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Block" })).not.toBeInTheDocument();
    await user.click(me);
    expect(me).toHaveAttribute("aria-expanded", "false");

    await user.click(sam);
    // A tablet draws the margin too, and the two sit side by side in it.
    act(() => {
      setViewport(834, 1210);
    });
    const block = screen.getByRole("button", { name: "Block" });
    expect(holderOf(block)).toContainElement(screen.getByRole("button", { name: "Report" }));
    expect(holderOf(block)).toHaveStyle({ flexDirection: "row", flexWrap: "wrap" });
    await user.click(block);
    expect(await screen.findAllByText("Blocked Sam. They aren’t told.")).not.toHaveLength(0);
    expect(sam).toHaveAttribute("aria-expanded", "false");
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(changes.made).toEqual([
      ["block", userIdOf(OTHER)],
      ["unblock", userIdOf(OTHER)],
    ]);
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  it("offers to unblock a blocked author, and says when it is done or did not work", async () => {
    const change = vi
      .fn<() => Promise<{ type: "done" } | { type: "failed"; error: string }>>()
      .mockResolvedValueOnce({ type: "failed", error: "Couldn’t unblock them." })
      .mockResolvedValueOnce({ type: "done" });
    renderDesk(view, { blocked: [{ id: "b1", blockedUserId: userIdOf(OTHER) }], change });
    const user = userEvent.setup();
    const sam = screen.getByRole("button", { name: "Sam, passage 1" });

    await user.click(sam);
    await user.click(screen.getByRole("button", { name: "Unblock" }));
    expect(await screen.findAllByText("Couldn’t unblock them.")).not.toHaveLength(0);
    await user.click(sam);
    await user.click(screen.getByRole("button", { name: "Unblock" }));
    expect(await screen.findAllByText("Unblocked Sam.")).not.toHaveLength(0);
  });

  it("says nothing of a block that was never sent", async () => {
    renderDesk(view, { change: () => Promise.resolve({ type: "ignored" }) });
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Sam, passage 1" }));
    await user.click(screen.getByRole("button", { name: "Block" }));

    expect(screen.queryByText("Blocked Sam. They aren’t told.")).not.toBeInTheDocument();
    expect(screen.queryByText("Unblocked Sam.")).not.toBeInTheDocument();
  });

  // Pins that a block hides its own writer's words again, and leaves others shown on request.
  it("keeps another writer's shown passage on the page when blocking someone", async () => {
    renderDesk(view, { blocked: [{ id: "b1", blockedUserId: userIdOf(THIRD) }] });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Kim, passage 2" }));
    await user.click(screen.getByRole("button", { name: /Show/ }));
    expect(screen.getByText("Nobody moved.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sam, passage 1" }));
    await user.click(screen.getByRole("button", { name: "Block" }));

    expect(await screen.findAllByText("Blocked Sam. They aren’t told.")).not.toHaveLength(0);
    expect(screen.getByText("Nobody moved.")).toBeInTheDocument();
  });

  it("puts a picked name away with a press on the empty page", async () => {
    renderDesk(view);
    const user = userEvent.setup();
    const sam = screen.getByRole("button", { name: "Sam, passage 1" });
    await user.click(sam);

    await user.click(screen.getByRole("region", { name: "The story so far" }));

    expect(sam).toHaveAttribute("aria-expanded", "false");
  });

  // Pins that a press in the margin does its own thing and is not also taken for a press on the
  // empty page, which puts the picked name away.
  it("keeps a name picked through presses on another name and on what it offers", async () => {
    renderDesk(view);
    const user = userEvent.setup();
    const sam = screen.getByRole("button", { name: "Sam, passage 1" });
    const kim = screen.getByRole("button", { name: "Kim, passage 2" });
    await user.click(sam);

    await user.click(kim);
    expect(kim).toHaveAttribute("aria-expanded", "true");

    await user.click(screen.getByRole("button", { name: "Report" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(kim).toHaveAttribute("aria-expanded", "true");
  });

  it("makes the picked passage's name the one Tab reaches, and keeps arrows off the page", async () => {
    renderDesk(view);
    const sam = screen.getByRole("button", { name: "Sam, passage 1" });
    const me = screen.getByRole("button", { name: "Me, passage 3" });
    expect(me).toHaveAttribute("tabindex", "0");

    await userEvent.setup().click(screen.getByText("The lamp went out."));

    expect(sam).toHaveAttribute("tabindex", "0");
    expect(me).toHaveAttribute("tabindex", "-1");
    // An arrow that moves between names must not scroll the story as well; any other key may.
    expect(fireEvent.keyDown(sam, { key: "ArrowDown" })).toBe(false);
    expect(fireEvent.keyDown(sam, { key: "ArrowUp" })).toBe(true);
    expect(fireEvent.keyDown(sam, { key: "a" })).toBe(true);
  });

  it("offers no block while another is being sent", async () => {
    renderDesk(view, { working: userIdOf(THIRD) });
    const change = screen.getByRole("button", { name: "Sam, passage 1" });

    await userEvent.setup().click(change);

    expect(screen.getByRole("button", { name: "Block" })).toBeDisabled();
  });

  // Pins that pointing at a name lights its passage, and leaving puts it out.
  it("lights a passage while its name or its text is pointed at", async () => {
    renderDesk(view);
    const user = userEvent.setup();
    const passage = screen.getByText("The lamp went out.");
    const unlit = passage.outerHTML;
    const sam = screen.getByRole("button", { name: "Sam, passage 1" });

    await user.hover(sam);
    expect(passage.outerHTML).not.toBe(unlit);
    await user.unhover(sam);
    expect(passage.outerHTML).toBe(unlit);
    await user.hover(passage);
    expect(passage.outerHTML).not.toBe(unlit);
    await user.unhover(passage);
    expect(passage.outerHTML).toBe(unlit);
  });

  // Pins who wrote what with room beside the story: it stays open while its rows are followed,
  // filters by writer, blocks the one chosen, and closes back to the button that opened it.
  it("lists who wrote what beside the story, by writer", async () => {
    const changes = changeLog();
    renderDesk(view, { change: changes.change });
    const user = userEvent.setup();
    const opener = screen.getByRole("button", { name: "Who wrote what" });

    await user.click(opener);
    const panel = screen.getByRole("region", { name: "Who wrote what" });
    expect(opener).toHaveAttribute("aria-expanded", "true");
    const writers = within(panel).getByRole("group", { name: "Writers" });
    expect(
      within(writers)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Everyone", "Sam", "Kim", "You"]);
    expect(within(panel).getByRole("button", { name: /Nobody moved\./ })).toHaveTextContent(
      /Kim\S* · /,
    );
    expect(within(panel).getByRole("button", { name: /Then a knock\./ })).toHaveTextContent(
      /^You · /,
    );

    // The row picked comes into view, once: a list as long as a story can hold it off screen.
    const scrolledTo = rowsScrolledTo();
    await user.click(within(panel).getByRole("button", { name: /Nobody moved\./ }));
    expect(scrolledTo).toEqual([expect.stringContaining("Nobody moved.")]);
    // With the list still beside the story, focus stays on the row.
    expect(within(panel).getByRole("button", { name: /Nobody moved\./ })).toHaveFocus();
    expect(within(panel).getByRole("button", { name: /Nobody moved\./ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    // The name in the margin is pressed too, and offers its block there instead of in the list.
    expect(within(panel).queryByRole("button", { name: /^Block/ })).not.toBeInTheDocument();

    await user.click(within(writers).getByRole("button", { name: "Sam" }));
    expect(within(writers).getByRole("button", { name: "Sam" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(panel).getByText("The lamp went out.")).toBeInTheDocument();
    expect(within(panel).queryByText("Then a knock.")).not.toBeInTheDocument();
    const block = within(panel).getByRole("button", { name: "Block Sam" });
    expect(block).toHaveAttribute("aria-busy", "false");
    await user.click(block);
    expect(changes.made).toEqual([["block", userIdOf(OTHER)]]);

    await user.click(within(writers).getByRole("button", { name: "You" }));
    expect(within(panel).queryByRole("button", { name: /^Block/ })).not.toBeInTheDocument();

    // A name in the margin keeps the list to its writer, and another's opens it to everyone.
    await user.click(screen.getByRole("button", { name: "Me, passage 3" }));
    expect(within(writers).getByRole("button", { name: "You" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "Sam, passage 1" }));
    expect(within(writers).getByRole("button", { name: "Everyone" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await user.click(within(panel).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: "Who wrote what" })).not.toBeInTheDocument();
    expect(opener).toHaveFocus();

    await user.click(opener);
    await user.click(opener);
    expect(screen.queryByRole("region", { name: "Who wrote what" })).not.toBeInTheDocument();
    await user.click(opener);
    within(screen.getByRole("region", { name: "Who wrote what" }))
      .getByRole("button", { name: "Close" })
      .focus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Who wrote what" })).not.toBeInTheDocument();
  });

  // Someone who deleted their data is nobody to block: their name is free for anyone to take.
  it("offers no block on an author who deleted their data", async () => {
    setViewport(INSTEAD, 900);
    const deleted = { authorName: "Deleted user", authorDeleted: true, removed: true, text: "" };
    renderDesk({
      ...view,
      passages: view.passages.map((passage) =>
        passage.id === "c1" ? { ...passage, ...deleted } : passage,
      ),
    });
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Deleted user, passage 1" }));
    expect(screen.queryByRole("button", { name: "Block" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Who wrote what" }));
    const panel = screen.getByRole("region", { name: "Who wrote what" });
    await user.click(within(panel).getByRole("button", { name: /This passage was removed\./ }));
    expect(within(panel).queryByRole("button", { name: /^Block/ })).not.toBeInTheDocument();

    const writers = within(panel).getByRole("group", { name: "Writers" });
    await user.click(within(writers).getByRole("button", { name: "Deleted user" }));
    expect(within(panel).queryByRole("button", { name: /^Block/ })).not.toBeInTheDocument();
  });

  // Pins that the panel never shows blocked words, only that a passage is there.
  it("keeps blocked and unanswered passages out of the list", async () => {
    renderDesk(view, {
      blocked: [{ id: "b1", blockedUserId: userIdOf(OTHER) }],
      vouchesFor: (userId) => userId !== userIdOf(THIRD),
    });
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Who wrote what" }));
    const panel = screen.getByRole("region", { name: "Who wrote what" });

    expect(panel).toHaveTextContent("Hidden because you blocked them");
    expect(within(panel).getByText("…")).toHaveAttribute("aria-label", "Loading the passage");
    expect(panel).not.toHaveTextContent("The lamp went out.");
    expect(panel).not.toHaveTextContent("Nobody moved.");
    expect(panel).toHaveTextContent("Then a knock.");

    await user.click(within(panel).getByRole("button", { name: "Sam" }));
    expect(within(panel).getByRole("button", { name: "Unblock Sam" })).toBeInTheDocument();
  });

  // Pins that the list claims no block it cannot vouch for: one held from before the failure may
  // have been undone since.
  it("says only that a passage is hidden while the list of blocks has failed", async () => {
    renderDesk(view, {
      status: "failed",
      blocked: [{ id: "b1", blockedUserId: userIdOf(OTHER) }],
    });

    await userEvent.setup().click(screen.getByRole("button", { name: "Who wrote what" }));

    const panel = screen.getByRole("region", { name: "Who wrote what" });
    expect(panel).toHaveTextContent("Hidden passage");
    expect(panel).not.toHaveTextContent("you blocked them");
  });

  // Pins that with no room for both, the panel takes the margin's place.
  it("blanks the margin while the list stands in its place", async () => {
    setViewport(INSTEAD, 900);
    renderDesk(view);
    const user = userEvent.setup();
    expect(screen.getByRole("button", { name: "Sam, passage 1" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Who wrote what" }));

    expect(screen.queryByRole("button", { name: "Sam, passage 1" })).not.toBeInTheDocument();
    const blanked = screen.getByRole("button", { name: "Sam, passage 1", hidden: true });
    expect(blanked.closest("[inert]")).not.toBeNull();
    const panel = screen.getByRole("region", { name: "Who wrote what" });
    await user.click(within(panel).getByRole("button", { name: /Nobody moved\./ }));
    expect(screen.getByRole("region", { name: "Who wrote what" })).toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: /Nobody moved\./ }));
    expect(within(panel).getByRole("button", { name: "Block Kim" })).toBeInTheDocument();
  });

  // Pins that a second block says why it does nothing yet, and leaves the row the reader picked.
  it("shows the list's block as busy while another is being sent", async () => {
    setViewport(INSTEAD, 900);
    const changes = changeLog();
    renderDesk(view, { change: changes.change, working: "Blocking…" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Who wrote what" }));
    const panel = screen.getByRole("region", { name: "Who wrote what" });
    const row = within(panel).getByRole("button", { name: /Nobody moved\./ });
    await user.click(row);

    const block = within(panel).getByRole("button", { name: "Blocking…" });
    expect(block).toHaveAttribute("aria-busy", "true");
    await user.click(block);

    expect(changes.made).toEqual([]);
    expect(row).toHaveAttribute("aria-current", "true");
  });

  // Pins that a list over the story gets out of the way of the passage asked for.
  it("closes a list that covers the story when a row is followed", async () => {
    setViewport(OVER, 900);
    renderDesk(view);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Who wrote what" }));
    await user.click(
      within(screen.getByRole("region", { name: "Who wrote what" })).getByRole("button", {
        name: /Nobody moved\./,
      }),
    );

    expect(screen.queryByRole("region", { name: "Who wrote what" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Kim, passage 2" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByText("Nobody moved.")).toHaveFocus();
  });

  it("offers many writers as one list to choose from", async () => {
    const passages = Array.from({ length: 7 }, (_, index) =>
      passageBy(`p-${index.toString()}`, `c${index.toString()}`, `Line ${index.toString()}.`),
    );
    renderDesk({ ...base, passages });
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Who wrote what" }));
    const panel = screen.getByRole("region", { name: "Who wrote what" });
    const picker = within(panel).getByRole("combobox");
    expect(within(panel).queryByRole("group", { name: "Writers" })).not.toBeInTheDocument();

    await user.selectOptions(picker, "p-3");
    expect(within(panel).getByText("Line 3.")).toBeInTheDocument();
    expect(within(panel).queryByText("Line 2.")).not.toBeInTheDocument();
    await user.selectOptions(picker, "Everyone");
    expect(within(panel).getByText("Line 2.")).toBeInTheDocument();
  });

  // Pins that the story fades out above the main button, which lies over it. Without the fade a line
  // of the story ends in a hard edge through its letters.
  it("fades the story out above the main button", () => {
    renderDesk(storyView({ participants: [ME, OTHER], holderId: ME, lastWriterId: OTHER }));
    const buttons = screen.getAllByRole("button", { name: "Write your passage" });
    const [fade, ...others] = fadesUpwards();

    expect(others).toEqual([]);
    expect(buttons.some((button) => fade?.parentElement?.parentElement?.contains(button))).toBe(
      true,
    );
  });

  // Pins which tools each screen gets, and where: a desk adds first and names its keys, a tablet
  // adds last, and a phone has no room to say "New paragraph" once there are words to count.
  it("lays the writing tools out for the screen", async () => {
    setViewport(1440, 900);
    const writerTurn = storyView({ participants: [ME, OTHER], holderId: ME, lastWriterId: OTHER });
    const { unmount } = renderPage(board(writerTurn));
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Your passage"));
    expect(screen.queryByText("⌘↵")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Your passage"), "A door.");
    expect(screen.getByText("⌘↵")).toBeInTheDocument();
    expect(add().compareDocumentPosition(suggest())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    act(() => {
      setViewport(834, 1210);
    });
    expect(screen.queryByText("⌘↵")).not.toBeInTheDocument();
    expect(suggest().compareDocumentPosition(add())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await user.clear(screen.getByLabelText("Your passage"));
    await user.click(screen.getByLabelText("Your passage"));
    await user.paste("x".repeat(285));
    expect(screen.getByText("5 characters over")).toBeInTheDocument();
    unmount();
    window.localStorage.clear();

    setViewport(390, 844);
    renderPage(board(writerTurn));
    await user.click(screen.getByLabelText("Your passage"));
    expect(screen.getByRole("checkbox", { name: "New paragraph" })).toHaveTextContent("paragraph");
    await user.paste("x".repeat(285));
    expect(screen.getByRole("checkbox", { name: "New paragraph" })).not.toHaveTextContent(
      "paragraph",
    );
    expect(screen.getByText("5 over")).toBeInTheDocument();
  });

  // Pins a desk writer's way in: nothing to fill until asked, and suggestions under the field.
  it("offers suggestions under the field, and closes them with Escape", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(500, { error: "internal_error" }))
        .mockResolvedValueOnce(jsonResponse(200, { suggestions: ["One.", "Two.", "Three."] })),
    );
    const myTurn = storyView({ participants: [ME, OTHER], holderId: ME, lastWriterId: OTHER });
    const mine = { ...myTurn, passages: view.passages };
    renderDesk(mine);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Write your passage" }));
    const field = screen.getByLabelText("Your passage");
    expect(field).toHaveFocus();
    // Far from the limit, typing says nothing about the length.
    const said = announcement.getSnapshot();
    await user.type(field, "A");
    expect(announcement.getSnapshot()).toBe(said);
    await user.clear(field);
    await user.click(screen.getByRole("button", { name: "Suggest" }));
    const heading = screen.getByRole("heading", { name: "Suggestions" });
    expect(heading).toHaveFocus();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(heading).toHaveFocus();
    expect(await screen.findByRole("button", { name: "One." })).toBeInTheDocument();
    expect(announcement.getSnapshot()).toBe("3 suggestions");

    await user.keyboard("{Escape}");
    expect(heading).not.toBeInTheDocument();
    expect(field).toHaveFocus();

    await user.type(field, "Words");
    expect(screen.getByText("⌘↵")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "New paragraph" })).toBeInTheDocument();
  });

  // Pins where a refused passage is told on a wide screen, and where a keyboard is left after it.
  it("tells a refused passage between the field and the checkbox", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockImplementation(() =>
          Promise.resolve(jsonResponse(400, { error: "text_not_allowed" })),
        ),
    );
    const myTurn = storyView({ participants: [ME, OTHER], holderId: ME, lastWriterId: OTHER });
    renderDesk({ ...myTurn, passages: view.passages });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Write your passage" }));
    const field = screen.getByLabelText("Your passage");
    await user.type(field, "Words");

    screen.getByRole("button", { name: "Add to the story" }).focus();
    await user.keyboard("{Enter}");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Couldn’t add your passage. Part of it breaks the rules. Change it and try again.",
    );
    await waitFor(() => {
      expect(field).toHaveFocus();
    });
    const newParagraph = screen.getByRole("checkbox", { name: "New paragraph" });
    expect(field.compareDocumentPosition(alert)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(alert.compareDocumentPosition(newParagraph)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(field).toHaveAccessibleDescription(/^Couldn’t add your passage\./);
    expect(field).toHaveAttribute("aria-invalid", "true");

    await user.click(newParagraph);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    await user.type(field, "!");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  // Pins that focus is not taken from under what the writer opened while the passage was on its way.
  it.each([
    { over: "a list of passages is open", button: "Who wrote what" },
    { over: "a question is asked", button: "Leave story" },
  ])("leaves focus where it is when a passage is refused while $over", async ({ button }) => {
    const reply = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", () => reply.promise);
    const myTurn = storyView({ participants: [ME, OTHER], holderId: ME, lastWriterId: OTHER });
    renderDesk({ ...myTurn, passages: view.passages });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Write your passage" }));
    const field = screen.getByLabelText("Your passage");
    await user.type(field, "Words");
    await user.click(screen.getByRole("button", { name: "Add to the story" }));
    await user.click(screen.getByRole("button", { name: button }));
    // Back where the press left it, the one place from which the field may take focus.
    screen.getByRole("button", { name: "Adding…", hidden: true }).focus();

    // A dialog hands focus back to itself, so only the call shows that the field was asked for it.
    const takesFocus = vi.spyOn(field, "focus");

    await act(async () => {
      reply.resolve(jsonResponse(400, { error: "text_not_allowed" }));
      await reply.promise;
    });
    await screen.findByText(/Part of it breaks/);
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(takesFocus).not.toHaveBeenCalled();
  });

  // Pins that Escape closes one thing at a time, and the one the writer opened last.
  it("closes suggestions before the list of passages beside them", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, { suggestions: ["One.", "Two.", "Three."] })),
    );
    const myTurn = storyView({ participants: [ME, OTHER], holderId: ME, lastWriterId: OTHER });
    renderDesk({ ...myTurn, passages: view.passages });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Who wrote what" }));
    await user.click(screen.getByRole("button", { name: "Write your passage" }));
    await user.click(screen.getByRole("button", { name: "Suggest" }));
    await screen.findByRole("button", { name: "One." });

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("heading", { name: "Suggestions" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Who wrote what" })).toBeInTheDocument();
    expect(screen.getByLabelText("Your passage")).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Who wrote what" })).not.toBeInTheDocument();
  });

  it("keeps the rail's words to a waiting story when nobody else has joined", () => {
    renderDesk(storyView({ participants: [ME], holderId: null, lastWriterId: ME }));
    const rail = screen.getByRole("complementary", { name: "About this story" });

    expect(
      within(rail).getByRole("heading", { name: "Waiting for someone to join" }),
    ).toBeInTheDocument();
    expect(within(rail).queryByText(/left$/)).not.toBeInTheDocument();
    expect(within(rail).queryByRole("button", { name: "Skip this turn" })).not.toBeInTheDocument();
  });

  it("moves the story when a new view arrives", () => {
    const { rerender } = renderDesk(view);
    const added = passageBy(OTHER, "c4", "The door opened.");

    rerender(inTheme(board({ ...view, passages: [...view.passages, added] })));

    expect(screen.getByText("The door opened.")).toBeInTheDocument();
  });
});

function board(shown: StoryView, refetch: () => void = () => undefined) {
  return (
    <StoryBoard
      onAnsweredLate={() => undefined}
      storyId="abc12"
      view={shown}
      refreshFailed={false}
      refetch={refetch}
    />
  );
}

function add(): HTMLElement {
  return screen.getByRole("button", { name: "Add to the story" });
}

function suggest(): HTMLElement {
  return screen.getByRole("button", { name: "Suggest" });
}

function renderDesk(shown: StoryView, blocks: Parameters<typeof fakeBlocks>[0] = {}) {
  const refetch = vi.fn<() => void>();

  return { ...renderPage(board(shown, refetch), fakeBlocks(blocks)), refetch };
}

/** The words of each row the list has brought into view since the call. */
function rowsScrolledTo(): string[] {
  const rows: string[] = [];
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
    if (this.id.startsWith("listed-")) {
      rows.push(this.textContent);
    }
  });

  return rows;
}

function changeLog() {
  const made: [BlockAction, string][] = [];

  return {
    made,
    change: (action: BlockAction, userId: string) => {
      made.push([action, userId]);

      return Promise.resolve({ type: "done" as const });
    },
  };
}

function fadesUpwards(): Element[] {
  return [...document.querySelectorAll("div")].filter(({ style }) =>
    style.backgroundImage.startsWith("linear-gradient(to top"),
  );
}
