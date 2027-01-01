import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ME,
  OTHER,
  THIRD,
  jsonResponse,
  passageBy,
  storyView,
} from "../../client/testing/testFixtures";
import type { BlockChange } from "../../client/logic/blocks";
import type { BlocksValue } from "../../client/hooks/useBlocks";
import { pieceId } from "../../client/logic/pieceId";
import type { StoryView } from "../../shared/api";
import { fakeBlocks, inTheme, renderPage, answerableQuestion } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { StoryBoard } from "./StoryBoard";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/lastReadPassage", () => ({
  lastReadPassage: { reach: () => undefined },
}));

vi.setConfig({ testTimeout: 15_000 });

type User = ReturnType<typeof userEvent.setup>;

afterEach(() => {
  // jsdom gives focus to a page made inert, where a browser would not.
  if ((document.activeElement?.closest("[inert]") ?? null) !== null) {
    throw new Error("Focus is in the page behind a panel");
  }
  vi.unstubAllGlobals();
  window.localStorage.clear();
  setViewport(0, 0);
});

const passages = [
  passageBy(ME, "c1", "The lamp went out."),
  passageBy(OTHER, "c2", "Nobody moved."),
  passageBy(THIRD, "c3", "Then a knock."),
  passageBy(ME, "c4", "I opened the door."),
];
const participants = [ME, OTHER, THIRD];
const samsTurn: StoryView = {
  ...storyView({ participants, holderId: OTHER, lastWriterId: ME, version: 5 }),
  passages,
};
const myTurn: StoryView = {
  ...storyView({ participants, holderId: ME, lastWriterId: THIRD, version: 6 }),
  passages: passages.slice(0, 3),
};

// Everything here is for a person at a keyboard: focus that falls to the page's body sends them back
// to its top, and a screen reader says nothing of what happened.
describe("focus after a question", () => {
  it("goes back to the button that asked once the question is cancelled", async () => {
    setViewport(1440, 900);
    renderPage(board(samsTurn), fakeBlocks());
    const user = userEvent.setup();
    const asker = screen.getByRole("button", { name: /^Skip this turn/ });
    await user.click(asker);

    await answerQuestion(user, "Cancel");

    await waitFor(() => {
      expect(asker).toHaveFocus();
    });
  });

  it.each([
    { asked: "Leave story", asker: /^Leave story/ },
    { asked: "Skip turn", asker: /^Skip this turn/ },
  ])("stays on the rail's button while '$asked' is out and after it fails", async (question) => {
    setViewport(1440, 900);
    const reply = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", () => reply.promise);
    renderPage(board(samsTurn));
    const user = userEvent.setup();
    const asker = screen.getByRole("button", { name: question.asker });
    await user.click(asker);
    await answerQuestion(user, question.asked);
    await waitFor(() => {
      expect(asker).toHaveFocus();
    });
    expect(asker).toHaveAttribute("aria-busy", "true");
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    reply.reject(new TypeError("offline"));

    await waitFor(() => {
      expect(asker).toHaveAttribute("aria-busy", "false");
    });
    expect(asker).toHaveFocus();
  });

  it.each([
    { asked: "Leave story", asker: /^Leave story/ },
    { asked: "Skip turn", asker: /^Skip .?Sam.?’s turn$/ },
  ])("goes to a phone's turn bar after '$asked' fails", async ({ asked, asker }) => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));
    renderPage(board(samsTurn));
    const user = userEvent.setup();
    await user.click(turnBar());
    await user.click(await screen.findByRole("button", { name: asker }));

    await answerQuestion(user, asked);

    await waitFor(() => {
      expect(turnBar()).toHaveFocus();
    });
  });

  it.each([
    { screenSize: "a desk", width: 1440, focused: () => screen.getByRole("heading", { level: 2 }) },
    { screenSize: "a phone", width: 390, focused: turnBar },
  ])(
    "goes to whose turn it is on $screenSize when the turn becomes the reader's own",
    async (at) => {
      setViewport(at.width, 900);
      const { rerender } = renderPage(board(samsTurn));
      const user = userEvent.setup();
      if (at.width < 960) {
        await user.click(turnBar());
      }
      await user.click(await screen.findByRole("button", { name: /^Skip .*turn$/ }));
      await screen.findByRole("alertdialog");

      rerender(inTheme(board(myTurn)));

      await waitFor(() => {
        expect(at.focused()).toHaveFocus();
      });
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    },
  );
});

// Pins that a keyboard reaches every tool before a word is written: they went as Tab left the empty
// field, which dropped focus on the page.
describe("Tab from an empty field", () => {
  it.each([
    { screenSize: "a desk", width: 1440, first: "New paragraph", second: "Suggest" },
    { screenSize: "a tablet", width: 820, first: "New paragraph", second: "Suggest" },
    { screenSize: "a phone", width: 390, first: "Suggest", second: "New paragraph" },
  ])("goes through the tools on $screenSize, and only then puts them away", async (at) => {
    setViewport(at.width, 1000);
    const { rerender } = renderPage(board(myTurn));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Write your passage" }));

    await user.tab();
    expect(tool(at.first)).toHaveFocus();
    await user.tab();
    expect(tool(at.second)).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Write your passage" })).not.toBeInTheDocument();
    await user.tab();
    expect(screen.getByRole("button", { name: "Write your passage" })).toBeInTheDocument();

    // A turn that passes takes the tool with it, and the next turn starts at rest.
    await user.click(screen.getByLabelText("Your passage"));
    await user.tab();
    rerender(inTheme(board({ ...samsTurn, passages: myTurn.passages })));
    rerender(inTheme(board(myTurn)));
    expect(screen.getByRole("button", { name: "Write your passage" })).toBeInTheDocument();
  });
});

// Pins that the tools go with the focus they were up for. The window's new width draws them again
// elsewhere, and a browser does not say that the button with focus has gone.
it("puts the tools away when a narrower window takes the button that had focus", async () => {
  setViewport(1440, 1000);
  renderPage(board(myTurn));
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Write your passage" }));
  await user.tab();
  // Safari skips a control that has no `tabindex` of its own.
  expect(tool("New paragraph")).toHaveAttribute("tabindex", "0");
  await user.tab();
  expect(tool("Suggest")).toHaveFocus();

  act(() => {
    setViewport(390, 1000);
  });

  expect(screen.getByRole("button", { name: "Write your passage" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Suggest" })).not.toBeInTheDocument();
});

describe("focus when what had it goes", () => {
  // Pins that keys and a screen reader stay out of the page a list lies over, where nothing they
  // reach can be seen.
  it("goes into a list that lies over a narrow desk's page, and back after it", async () => {
    setViewport(1100, 900);
    renderPage(board(samsTurn));
    const user = userEvent.setup();
    const opener = screen.getByRole("button", { name: "Who wrote what" });

    await user.click(opener);

    const list = screen.getByRole("region", { name: "Who wrote what" });
    expect(within(list).getByRole("heading", { name: "Who wrote what" })).toHaveFocus();
    expect(within(list).getByRole("status")).toBeInTheDocument();
    expect(opener.closest("[inert]")).not.toBeNull();
    expect(list.closest("[inert]")).toBeNull();

    await user.keyboard("{Escape}");
    expect(opener).toHaveFocus();
    expect(opener.closest("[inert]")).toBeNull();
  });

  it("lands on the first passage after a phone's 'Go to the start'", async () => {
    renderPage(board(samsTurn));
    const user = userEvent.setup();
    await user.click(turnBar());

    await user.click(await screen.findByRole("button", { name: "Go to the start" }));
    await settled();

    expect(piece("c1")).toHaveFocus();
  });

  it("goes to the field when a desk's suggestions are closed", async () => {
    setViewport(1440, 900);
    stubSuggestions();
    renderPage(board(myTurn));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your passage"), "Hi");
    await user.click(screen.getByRole("button", { name: "Suggest" }));
    await screen.findByRole("button", { name: "One." });

    await user.click(screen.getByRole("button", { name: "Close suggestions" }));

    expect(screen.getByLabelText("Your passage")).toHaveFocus();
  });

  it("goes to the turn bar when the turn passes under a phone's suggestions", async () => {
    stubSuggestions();
    const { rerender } = renderPage(board(myTurn));
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Your passage"));
    await user.click(screen.getByRole("button", { name: "Suggest" }));
    (await screen.findByRole("button", { name: "One." })).focus();

    rerender(inTheme(board({ ...samsTurn, passages: myTurn.passages })));

    await waitFor(() => {
      expect(turnBar()).toHaveFocus();
    });
  });

  it.each([
    { screenSize: "a desk", width: 1440, focused: () => screen.getByRole("heading", { level: 2 }) },
    { screenSize: "a tablet", width: 820, focused: turnBar },
  ])(
    "goes to whose turn it is when the turn passes under $screenSize's suggestions",
    async (at) => {
      setViewport(at.width, 1000);
      stubSuggestions();
      const { rerender } = renderPage(board(myTurn));
      const user = userEvent.setup();
      await user.click(screen.getByLabelText("Your passage"));
      await user.click(screen.getByRole("button", { name: "Suggest" }));
      await screen.findByRole("button", { name: "One." });
      expect(screen.getByRole("heading", { name: "Suggestions" })).toHaveFocus();

      rerender(inTheme(board({ ...samsTurn, passages: myTurn.passages })));

      await waitFor(() => {
        expect(at.focused()).toHaveFocus();
      });
    },
  );

  // Pins the passage as the place kept, before and after its text gives way to its stand-in.
  it.each([
    { from: "a phone's menu", width: 390, block: blockFromMenu },
    { from: "the margin", width: 1440, block: blockFromMargin },
  ])("stays with the passage whose author is blocked from $from", async ({ width, block }) => {
    setViewport(width, 900);
    const answer = Promise.withResolvers<BlockChange>();
    const change: BlocksValue["change"] = () => answer.promise;
    const { rerender } = renderPage(board(samsTurn), fakeBlocks({ change }));
    await block(userEvent.setup());
    await settled();
    expect(piece("c2")).toHaveFocus();

    const blocked = [{ id: "b1", blockedUserId: passages[1]?.authorId ?? "", displayName: "Sam" }];
    rerender(inTheme(board(samsTurn), fakeBlocks({ change, blocked })));
    await act(async () => {
      answer.resolve({ type: "done" });
      await settled();
    });

    expect(piece("c2")).not.toHaveTextContent("Nobody moved.");
    expect(piece("c2")).toHaveFocus();
  });
});

it.each([
  { from: "a desk's rail", width: 1440 },
  { from: "a phone's details", width: 390 },
])("goes back to the invite button in $from once a refused link is closed", async ({ width }) => {
  setViewport(width, 900);
  // jsdom has no clipboard: `setup` adds the one this spies on.
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("refused"));
  renderPage(board(samsTurn));
  if (width < 960) {
    await user.click(turnBar());
  }
  const invite = await screen.findByRole("button", { name: /^Copy invite link/ });
  await user.click(invite);

  await user.click(await screen.findByRole("button", { name: "Close message" }));

  expect(invite).toHaveFocus();
});

// Pins that undoing a block does not send focus to the page behind the list it was made in.
describe("focus after a block made in the list is undone", () => {
  it.each([
    {
      title: "stays in the list",
      closesList: false,
      focused: () => screen.getByRole("button", { name: /Nobody moved\./ }),
    },
    {
      title: "goes to the passage once the list has closed",
      closesList: true,
      focused: () => piece("c2"),
    },
  ])("$title", async ({ closesList, focused }) => {
    setViewport(1100, 900);
    renderPage(board(samsTurn), fakeBlocks());
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Who wrote what" }));
    const list = screen.getByRole("region", { name: "Who wrote what" });
    await user.click(
      within(within(list).getByRole("group", { name: "Writers" })).getByRole("button", {
        name: "Sam",
      }),
    );
    await user.click(within(list).getByRole("button", { name: "Block Sam" }));
    const undo = await screen.findByRole("button", { name: "Undo" });
    if (closesList) {
      await user.click(within(list).getByRole("button", { name: "Close" }));
    }

    await user.click(undo);
    await settled();

    expect(focused()).toHaveFocus();
  });
});

// Pins that what a panel covers the page to show is also read out from inside it: a screen reader
// hears nothing from the page behind.
describe("what a panel says", () => {
  it("reads out a phone's suggestions being asked for and arriving", async () => {
    const reply = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", () => reply.promise);
    renderPage(board(myTurn));
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Your passage"));
    await user.click(screen.getByRole("button", { name: "Suggest" }));
    const said = within(await screen.findByRole("dialog")).getByRole("status");
    expect(said).toHaveTextContent("Suggesting…");

    reply.resolve(jsonResponse(200, { suggestions: ["One.", "Two.", "Three."] }));

    await waitFor(() => {
      expect(said).toHaveTextContent("3 suggestions");
    });
  });

  it("reads out what a tablet's panel has done", async () => {
    setViewport(800, 900);
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    renderPage(board(samsTurn));
    await user.click(turnBar());
    const panel = screen.getByRole("heading", { name: "The story" }).closest("[aria-modal]");
    if (!(panel instanceof HTMLElement)) {
      throw new Error("The panel is not modal");
    }
    expect(within(panel).getByRole("heading", { name: "The story" })).toHaveFocus();

    await user.click(within(panel).getByRole("button", { name: /Copy invite link/ }));

    await waitFor(() => {
      expect(within(panel).getByRole("status")).toHaveTextContent("Link copied.");
    });
  });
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

function turnBar(): HTMLElement {
  return screen.getByRole("button", { name: /Story details$/ });
}

function tool(name: string): HTMLElement {
  return screen.getByRole(name === "New paragraph" ? "checkbox" : "button", { name });
}

function piece(passageId: string): HTMLElement | null {
  return document.getElementById(pieceId(passageId));
}

function stubSuggestions(): void {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(jsonResponse(200, { suggestions: ["One.", "Two.", "Three."] })),
  );
}

async function answerQuestion(user: User, name: string): Promise<void> {
  await user.click(within(await answerableQuestion()).getByRole("button", { name }));
}

async function blockFromMenu(user: User): Promise<void> {
  await user.click(screen.getByText("Nobody moved."));
  await user.click(screen.getByRole("button", { name: "More for Sam" }));
  await user.click(await screen.findByRole("menuitem", { name: "Block Sam" }));
}

async function blockFromMargin(user: User): Promise<void> {
  screen.getByRole("button", { name: "Sam, passage 2" }).focus();
  await user.keyboard("{Enter}");
  screen.getByRole("button", { name: "Block" }).focus();
  await user.keyboard("{Enter}");
}

// Long enough for a menu or a sheet to give focus back, which would take it from the page.
function settled(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 50));
}
