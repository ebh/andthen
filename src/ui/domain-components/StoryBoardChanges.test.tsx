import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ME,
  OTHER,
  THIRD,
  jsonResponse,
  noContentResponse,
  storyView,
} from "../../client/testing/testFixtures";
import type { BlockChange } from "../../client/logic/blocks";
import type { BlocksValue } from "../../client/hooks/useBlocks";
import type { StoryView } from "../../shared/api";
import { fakeBlocks, inTheme, renderPage, answerableQuestion } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { StoryBoard } from "./StoryBoard";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/lastReadPassage", () => ({
  lastReadPassage: { reach: () => undefined },
}));

vi.setConfig({ testTimeout: 15_000 });

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  setViewport(0, 0);
});

const participants = [ME, OTHER, THIRD];
const samsTurn = storyView({ participants, holderId: OTHER, lastWriterId: ME, version: 5 });
const kimsTurn = storyView({ participants, holderId: THIRD, lastWriterId: OTHER, version: 6 });
const samsNextTurn = storyView({ participants, holderId: OTHER, lastWriterId: ME, version: 8 });
const myTurn = storyView({ participants, holderId: ME, lastWriterId: THIRD, version: 7 });

describe("a turn that passes while something is open", () => {
  // Pins that agreeing to skip one writer can never skip the next one.
  it("closes the question about skipping it, and never asks it again by itself", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(noContentResponse());
    vi.stubGlobal("fetch", fetchMock);
    const { rerender } = renderPage(board(samsTurn));
    const user = userEvent.setup();
    await askToSkip(user);

    rerender(inTheme(board(kimsTurn)));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    rerender(inTheme(board(samsNextTurn)));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    await user.click(within(await askToSkip(user)).getByRole("button", { name: "Skip turn" }));
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "/api/stories/abc12/skip",
      expect.objectContaining({ body: JSON.stringify({ turnVersion: 8 }) }),
    );
  });

  it("closes a phone's suggestions", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(jsonResponse(200, { suggestions: ["One.", "Two.", "Three."] })),
    );
    const { rerender } = renderPage(board(myTurn));
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Your passage"));
    await user.click(screen.getByRole("button", { name: "Suggest" }));
    await screen.findByRole("button", { name: "One." });

    rerender(inTheme(board(samsNextTurn)));

    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Suggestions" })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

// Pins that undo gives a writer their own words back after a pick. The browser's undo cannot: it
// forgets text that code has replaced.
it("brings the writer's words back with the undo keys after they pick a suggestion", async () => {
  setViewport(1280, 900);
  vi.stubGlobal("fetch", () =>
    Promise.resolve(jsonResponse(200, { suggestions: ["One.", "Two.", "Three."] })),
  );
  renderPage(board(myTurn));
  const user = userEvent.setup();
  const field = screen.getByLabelText("Your passage");
  await user.type(field, "My own words");
  await user.click(screen.getByRole("button", { name: "Suggest" }));
  await user.click(await screen.findByRole("button", { name: "One." }));
  expect(field).toHaveValue("One.");

  await user.type(field, "{Meta>}z{/Meta}");

  expect(field).toHaveValue("My own words");

  // The button under the field does the same, and leaves a writer ready to go on.
  await user.click(screen.getByRole("button", { name: "Suggest" }));
  await user.click(await screen.findByRole("button", { name: "Two." }));
  await user.click(screen.getByRole("button", { name: "Bring back your words" }));
  expect(field).toHaveValue("My own words");
  expect(field).toHaveFocus();
});

// Pins that a tablet turned on its side never shows a list of passages under the title of another
// panel: the rail shows the story's details there.
it("closes the story's details when the screen becomes wide enough for the rail", async () => {
  setViewport(800, 900);
  renderPage(board(samsTurn));
  await userEvent.setup().click(screen.getByRole("button", { name: /Story details$/ }));
  expect(screen.getByRole("heading", { name: "The story" })).toBeInTheDocument();

  act(() => {
    setViewport(1180, 820);
  });

  expect(screen.getByRole("complementary", { name: "About this story" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "The story" })).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "The story" })).not.toBeInTheDocument();
});

// Pins that a person who agreed to leave is told it is being done, and cannot ask twice.
it("says it is leaving while a slow server answers", async () => {
  const answer = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", () => answer.promise);
  setViewport(1280, 900);
  renderPage(board(samsTurn));
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Leave story" }));
  const question = await answerableQuestion();
  await user.click(within(question).getByRole("button", { name: "Leave story" }));

  const leaving = await screen.findByRole("button", { name: "Leaving…" });
  expect(leaving).toHaveAttribute("aria-busy", "true");
  await user.click(leaving);
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

  answer.reject(new TypeError("offline"));
  expect(await screen.findByRole("button", { name: "Leave story" })).toHaveAttribute(
    "aria-busy",
    "false",
  );
});

it.each(["{Escape}", "Cancel"])(
  "gives focus back to the rail's button after %s",
  async (answer) => {
    setViewport(1280, 900);
    renderPage(board(samsTurn));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Leave story" }));
    const question = await answerableQuestion();

    await (answer === "Cancel"
      ? user.click(within(question).getByRole("button", { name: answer }))
      : user.keyboard(answer));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Leave story" })).toHaveFocus();
    });
  },
);

it("says it is skipping over the page of a phone, whose details have closed", async () => {
  const answer = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", () => answer.promise);
  renderPage(board(samsTurn));
  const user = userEvent.setup();
  await user.click(within(await askToSkip(user)).getByRole("button", { name: "Skip turn" }));

  expect((await screen.findAllByText("Skipping…")).length).toBeGreaterThan(0);

  answer.resolve(noContentResponse());
  await waitFor(() => {
    expect(screen.queryAllByText("Skipping…")).toEqual([]);
  });
});

it("says it is leaving over the page of a phone, whose details have closed", async () => {
  const answer = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", () => answer.promise);
  renderPage(board(samsTurn));
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /Story details$/ }));
  await user.click(await screen.findByRole("button", { name: "Leave story" }));
  const question = await answerableQuestion("Leave this story?");
  await user.click(within(question).getByRole("button", { name: "Leave story" }));

  expect((await screen.findAllByText("Leaving…")).length).toBeGreaterThan(0);
  expect(screen.queryByText("Skipping…")).not.toBeInTheDocument();

  await act(async () => {
    answer.resolve(noContentResponse());
    await answer.promise;
  });

  // The words stay in the announcement region, which is read and not seen.
  await waitFor(() => {
    expect(screen.queryAllByText("Leaving…").map((said) => said.getAttribute("role"))).toEqual([
      "status",
    ]);
  });
});

it("names a phone's sheet after what it shows, and gives its heading the first focus", async () => {
  renderPage(board(samsTurn));
  await userEvent.setup().click(screen.getByRole("button", { name: /Story details$/ }));

  const heading = await screen.findByRole("heading", { name: "The story" });

  expect(heading.closest("dialog")).toHaveAttribute("aria-label", "The story");
  expect(heading).toHaveAttribute("autofocus");
});

// A list that failed to load after the block does not name it, so there is nothing to undo with yet.
it.each<{ why: string; undone: BlockChange; says: string; reloads: number }>([
  {
    why: "the server refused",
    undone: { type: "failed", error: "Couldn’t unblock them. Try again." },
    says: "Couldn’t unblock them. Try again.",
    reloads: 0,
  },
  {
    why: "the list of blocks did not load",
    undone: { type: "ignored" },
    says: "Couldn’t unblock. Try again.",
    reloads: 1,
  },
])("says that undoing a block did not work when $why", async ({ undone, says, reloads }) => {
  setViewport(390, 844);
  const change = vi
    .fn<BlocksValue["change"]>()
    .mockResolvedValueOnce({ type: "done" })
    .mockResolvedValueOnce(undone);
  const tryAgain = vi.fn<() => void>();
  renderPage(board(kimsTurn), fakeBlocks({ change, tryAgain }));
  const user = userEvent.setup();
  await user.click(screen.getByText(kimsTurn.passages.at(-1)?.text ?? ""));
  await user.click(screen.getByRole("button", { name: "More for Sam" }));
  await user.click(await screen.findByRole("menuitem", { name: "Block Sam" }));

  await user.click(await screen.findByRole("button", { name: "Undo" }));

  expect(change).toHaveBeenLastCalledWith("unblock", "u-p-other");
  expect(await screen.findAllByText(says)).not.toHaveLength(0);
  expect(tryAgain).toHaveBeenCalledTimes(reloads);
});

it("shows the invite link itself when the browser refuses to copy it", async () => {
  setViewport(1280, 900);
  renderPage(board(samsTurn));
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("refused"));

  await user.click(screen.getByRole("button", { name: "Copy invite link" }));

  expect(await screen.findByDisplayValue(/^https?:.*\/abc12$/)).toBeInTheDocument();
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

async function askToSkip(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await user.click(screen.getByRole("button", { name: /Story details$/ }));
  await user.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: /^Skip .?Sam.?’s turn$/,
    }),
  );

  return answerableQuestion();
}
