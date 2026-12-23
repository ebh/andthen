import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { takeLeftStoryNote } from "../../client/logic/leftStoryNote";
import {
  ME,
  OTHER,
  THIRD,
  jsonResponse,
  noContentResponse,
  storyView,
} from "../../client/testing/testFixtures";
import { dismissTo } from "../testing/routerStub";
import { StoryBoard } from "./StoryBoard";
import { keyboardClearance } from "../testing/keyboardClearanceStub";
import { inTheme, renderPage } from "../testing/testRender";
import { setScreen } from "../testing/testScreen";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock(
  "../shell/useKeepAboveKeyboard",
  async () => (await import("../testing/keyboardClearanceStub")).keyboardClearanceModule,
);

// A shared CI runner under coverage runs the long flows here about ten times slower than a laptop,
// which can pass the 5s default.
vi.setConfig({ testTimeout: 15_000 });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const alone = storyView({ participants: [ME], holderId: null, lastWriterId: ME });
const someoneElsesTurn = storyView({
  participants: [ME, OTHER, THIRD],
  holderId: OTHER,
  lastWriterId: THIRD,
  version: 5,
});
const myTurn = storyView({ participants: [ME, OTHER, THIRD], holderId: ME, lastWriterId: OTHER });

vi.mock("../shell/AboveKeyboard", async () => {
  const { createElement } = await import("react");

  return {
    AboveKeyboard: ({ children }: { children: ReactNode }) =>
      createElement("div", { "data-testid": "above-keyboard" }, children),
  };
});

describe("StoryBoard", () => {
  // Pins that what lifts the bar is on the page before the bar is. The bar arrives after the "Write
  // your passage" button has opened the keyboard, and what mounts then never hears where the
  // keyboard is, so on iOS the bar would sit behind it.
  it("has the keyboard lift ready before the bar arrives", () => {
    const refetch = vi.fn<() => void>();
    const board = (view: typeof myTurn) =>
      inTheme(<StoryBoard storyId="abc12" view={view} refreshFailed={false} refetch={refetch} />);
    const { rerender } = render(board(someoneElsesTurn));

    const lift = screen.getByTestId("above-keyboard");
    expect(lift).toBeEmptyDOMElement();

    rerender(board(myTurn));

    expect(screen.getByTestId("above-keyboard")).toBe(lift);
    expect(within(lift).getByRole("button", { name: "Add to the story" })).toBeInTheDocument();
  });

  // Pins that the composer tells the keyboard hook all it scrolls by. Without any one of these the line
  // being typed can end up behind the bar.
  it("reports the field's focus, typing, caret and size", async () => {
    renderPage(
      <StoryBoard
        storyId="abc12"
        view={myTurn}
        refreshFailed={false}
        refetch={vi.fn<() => void>()}
      />,
    );
    const user = userEvent.setup();

    const field = screen.getByLabelText("Your passage");
    await user.type(field, "Hi");
    // jsdom reports no caret that only moves.
    fireEvent.select(field);
    await user.tab();

    expect(keyboardClearance.onFocus).toHaveBeenCalledOnce();
    expect(keyboardClearance.onType).toHaveBeenLastCalledWith("Hi");
    expect(keyboardClearance.onCaretMove).toHaveBeenLastCalledWith(2);
    // jsdom lays nothing out, so only the first layout arrives.
    expect(keyboardClearance.onTargetLayout).toHaveBeenCalledExactlyOnceWith(expect.anything(), "");
    expect(keyboardClearance.onBlur).toHaveBeenCalledOnce();
  });

  it("shows a lone writer the invite link and no composer", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>());
    renderBoard(alone);
    const user = userEvent.setup();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("And then…");
    expect(screen.getByRole("link", { name: "Your stories" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("region", { name: "Turn" })).toHaveTextContent(
      "Waiting for someone to join",
    );
    expect(screen.queryByRole("progressbar", { hidden: true })).not.toBeInTheDocument();
    expect(screen.getByText(/Nobody else has joined yet/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Your passage")).not.toBeInTheDocument();
    expect(screen.queryByText(/Couldn’t refresh/)).not.toBeInTheDocument();

    const invite = `${window.location.origin}/abc12`;
    const field = screen.getByLabelText("Invite link");
    expect(field).toHaveValue(invite);
    expect(field).toHaveAttribute("readonly");

    // The invite link stays on the page while nobody else has joined, so the sheet leaves it out.
    await openSheet(user);
    expect(screen.getAllByLabelText("Invite link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "support@andthen.page" })).toHaveAttribute(
      "href",
      "mailto:support@andthen.page",
    );
    expect(screen.queryByText("Link copied.")).not.toBeInTheDocument();
    expect(screen.queryByText(/Couldn’t copy/)).not.toBeInTheDocument();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValueOnce();
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    expect(await screen.findByText("Link copied.")).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(invite);

    writeText.mockRejectedValueOnce(new Error("denied"));
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    expect(await screen.findByText(/Couldn’t copy/)).toBeInTheDocument();
    expect(screen.queryByText("Link copied.")).not.toBeInTheDocument();
  });

  it("shows someone else's turn, offers no writing, and retries a failed reload", async () => {
    const refetch = renderBoard(someoneElsesTurn, true);
    const user = userEvent.setup();

    expect(screen.getByRole("region", { name: "Turn" })).toHaveTextContent("It’s Sam’s turn");
    // The row starts with the holder, so the next writer sits beside them.
    expect(
      within(screen.getByRole("region", { name: "Turn" })).getByRole("button").textContent,
    ).toBe("SKMIt’s Sam’s turn");
    // Decorative in the row, since the sheet says how long is left, but it must be there for sighted users.
    expect(screen.getByRole("progressbar", { hidden: true })).toBeInTheDocument();
    await openSheet(user);
    // The wording is describeTimeLeft's. `endsAt` and `now` come from separate clocks, so the minutes can vary.
    expect(screen.getByText(/m left$/)).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Turn order" }))
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Me (you)", "Sam (has the turn)", "Kim"]);
    // Waits off screen, so it slides in when the turn arrives.
    expect(screen.queryByRole("button", { name: "Write your passage" })).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Write your passage", hidden: true }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Nobody else has joined yet/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Your passage")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Suggest" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "New paragraph" })).not.toBeInTheDocument();

    expect(screen.getByText(/Couldn’t refresh the story\./)).toHaveAttribute("role", "alert");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledOnce();

    const { dialog } = await openDialog(user);
    expect(dialog).toHaveTextContent(
      /Your passages stay in the story under your name\. You’ll drop out of the turn order\. You can rejoin from the invite link\./,
    );
    expect(dialog).not.toHaveTextContent("If you leave");
  });

  it("folds the writers beyond the first five into a count in the row", () => {
    const view = storyView({ participants: [ME, OTHER, THIRD], holderId: ME, lastWriterId: OTHER });
    renderBoard({
      ...view,
      participants: Array.from({ length: 7 }, (_, index) => ({
        id: index === 0 ? ME : `p${index.toString()}`,
        userId: `u${index.toString()}`,
        displayName: `Writer ${index.toString()}`,
      })),
    });

    expect(
      within(screen.getByRole("region", { name: "Turn" })).getByRole("button"),
    ).toHaveTextContent("+2");
  });

  it("keeps the turn order in the sheet and offers no jump to the composer on a wide screen", async () => {
    setScreen({ wide: true, hover: true });
    renderBoard(myTurn);
    const user = userEvent.setup();

    expect(screen.queryByRole("list", { name: "Turn order" })).not.toBeInTheDocument();
    await openSheet(user);
    expect(
      within(screen.getByRole("list", { name: "Turn order" })).getByText("Me (you have the turn)"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Write your passage" })).not.toBeInTheDocument();
  });

  it("keeps Show authors in the settings sheet, which the gear opens on a narrow screen", async () => {
    renderBoard(myTurn);
    const user = userEvent.setup();

    expect(screen.queryByRole("switch", { name: "Show authors" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await screen.findByRole("heading", { name: "Settings" });
    await user.click(screen.getByRole("switch", { name: "Show authors" }));
    expect(screen.getByRole("switch", { name: "Show authors" })).toBeChecked();
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Settings" })).not.toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Settings" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(await screen.findByRole("switch", { name: "Show authors" })).toBeChecked();
  });

  it("offers no settings gear on a wide screen, which always shows authors", () => {
    setScreen({ wide: true, hover: true });
    renderBoard(myTurn);

    expect(screen.queryByRole("button", { name: "Settings" })).not.toBeInTheDocument();
  });

  it("walks a writer through a turn: suggestions, a stale turn, a rejected passage, then sending", async () => {
    const hostile = '<img src=x onerror="alert(1)"> <b>bold</b>';
    const suggestionsRequest = inFlight();
    const staleSend = inFlight();
    const rejectedSend = inFlight();
    const goodSend = inFlight();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockReturnValueOnce(suggestionsRequest.response)
      .mockReturnValueOnce(staleSend.response)
      .mockReturnValueOnce(rejectedSend.response)
      .mockReturnValueOnce(goodSend.response)
      .mockResolvedValueOnce(jsonResponse(403, { error: "not_your_turn" }));
    vi.stubGlobal("fetch", fetchMock);
    const refetch = vi.fn<() => void>();
    const { container, rerender } = renderPage(
      <StrictMode>
        <StoryBoard storyId="abc12" view={myTurn} refreshFailed={false} refetch={refetch} />
      </StrictMode>,
    );
    const user = userEvent.setup();
    const field = screen.getByLabelText("Your passage");
    expect(field).not.toHaveFocus();
    // jsdom has no layout, so the pinned button counts as off screen: hidden from the accessibility tree and not pressable by a pointer.
    fireEvent.click(screen.getByRole("button", { name: "Write your passage", hidden: true }));
    expect(field).toHaveFocus();
    const send = screen.getByRole("button", { name: "Add to the story" });
    const newParagraph = screen.getByRole("checkbox", { name: "New paragraph" });
    expect(send).toBeDisabled();

    // Counting is validation.test.ts's; this checks the screen shows one count and the over-limit state.
    await user.type(field, "Hi 👨‍👩‍👧");
    expect(screen.getByText("276 left")).toBeInTheDocument();
    expect(send).toBeEnabled();
    await user.clear(field);
    await user.click(field);
    await user.paste("x".repeat(280));
    expect(screen.getByText("0 left")).toBeInTheDocument();
    expect(send).toBeEnabled();
    await user.type(field, "x");
    expect(screen.getByText("1 over")).toBeInTheDocument();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription("1 over");
    expect(send).toBeDisabled();
    await user.clear(field);
    await user.type(field, "My own words");

    await user.click(screen.getByRole("button", { name: "Suggest" }));
    expect(await screen.findByText("Suggesting…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Suggest", hidden: true })).toBeDisabled();
    expect(screen.getByRole("heading", { name: "Suggestions" })).toBeInTheDocument();
    suggestionsRequest.finish(jsonResponse(200, { suggestions: [hostile, "Two.", "Three."] }));
    expect(await screen.findByRole("button", { name: hostile })).toBeInTheDocument();
    expect(container.querySelector("img, b")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Two." }));
    expect(screen.queryByRole("heading", { name: "Suggestions" })).not.toBeInTheDocument();
    expect(field).toHaveValue("Two.");
    expect(field).toHaveFocus();
    expect(fetchMock).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(field).toHaveValue("My own words");
    expect(field).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();

    // On the web the check box is a drawn box over a hidden input the pointer cannot reach, so the visible label is pressed.
    const newParagraphLabel = screen.getByText("New paragraph");
    await user.click(newParagraphLabel);
    expect(newParagraph).toBeChecked();
    await user.click(newParagraphLabel);
    expect(newParagraph).not.toBeChecked();
    await user.click(newParagraphLabel);
    await user.click(send);
    // Busy is not "not ready": the button stays enabled at full strength.
    const adding = await screen.findByRole("button", { name: "Adding…" });
    expect(adding).toHaveAttribute("aria-busy", "true");
    expect(adding).toBeEnabled();
    staleSend.finish(jsonResponse(409, { error: "stale_turn" }));
    // The story changed, so the composer is about to go: the page says so, above the story.
    const pageAlert = await screen.findByText(/The story changed while you were writing/);
    expect(pageAlert).toHaveAttribute("role", "alert");
    expect(
      pageAlert.compareDocumentPosition(screen.getByRole("region", { name: "The story so far" })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(field).toHaveValue("My own words");
    expect(newParagraph).toBeChecked();
    expect(refetch).toHaveBeenCalledOnce();

    await user.click(send);
    // Busy is not "not ready": the button stays enabled at full strength.
    expect(await screen.findByRole("button", { name: "Adding…" })).toBeEnabled();
    expect(screen.queryByText(/The story changed while you were writing/)).not.toBeInTheDocument();
    rejectedSend.finish(jsonResponse(400, { error: "invalid_passage" }));
    // The composer stays, so the failure sits under its button.
    const composerAlert = await screen.findByText(/That passage can’t be sent/);
    expect(composerAlert).toHaveAttribute("role", "alert");
    expect(
      field.compareDocumentPosition(composerAlert) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(refetch).toHaveBeenCalledOnce();

    const newer = storyView({
      participants: [ME, OTHER, THIRD],
      holderId: ME,
      lastWriterId: OTHER,
      version: 4,
    });
    rerender(
      inTheme(
        <StrictMode>
          <StoryBoard storyId="abc12" view={newer} refreshFailed={false} refetch={refetch} />
        </StrictMode>,
      ),
    );
    expect(screen.queryByText(/That passage can’t be sent/)).not.toBeInTheDocument();
    expect(field).toHaveValue("My own words");

    await user.click(send);
    goodSend.finish(jsonResponse(201, { passageId: "c9" }));
    await waitFor(() => {
      expect(field).toHaveValue("");
    });
    expect(newParagraph).not.toBeChecked();
    expect(refetch).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      4,
      "/api/stories/abc12/passages",
      expect.objectContaining({
        body: JSON.stringify({ text: "My own words", turnVersion: 4, startsParagraph: true }),
      }),
    );

    await user.click(screen.getByRole("button", { name: "Suggest" }));
    expect(await screen.findByText("It’s no longer your turn.")).toHaveAttribute("role", "alert");
    expect(refetch).toHaveBeenCalledTimes(3);
  });

  it("never shows suggestions asked for in a turn that has passed, even one still on its way", async () => {
    const lateRequest = inFlight();
    const freshRequest = inFlight();
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockReturnValueOnce(lateRequest.response)
        .mockReturnValueOnce(freshRequest.response),
    );
    const refetch = vi.fn<() => void>();
    const { rerender } = renderPage(
      <StoryBoard storyId="abc12" view={myTurn} refreshFailed={false} refetch={refetch} />,
    );
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Suggest" }));
    expect(await screen.findByText("Suggesting…")).toBeInTheDocument();
    rerender(
      inTheme(
        <StoryBoard
          storyId="abc12"
          view={someoneElsesTurn}
          refreshFailed={false}
          refetch={refetch}
        />,
      ),
    );
    // The sheet goes with the turn.
    expect(screen.queryByRole("heading", { name: "Suggestions" })).not.toBeInTheDocument();
    rerender(
      inTheme(<StoryBoard storyId="abc12" view={myTurn} refreshFailed={false} refetch={refetch} />),
    );
    await user.click(screen.getByRole("button", { name: "Suggest" }));

    lateRequest.finish(jsonResponse(200, { suggestions: ["Old one.", "Old two.", "Old three."] }));
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(screen.queryByRole("button", { name: "Old one." })).not.toBeInTheDocument();
    expect(screen.getByText("Suggesting…")).toBeInTheDocument();

    freshRequest.finish(jsonResponse(200, { suggestions: ["New one.", "New two.", "New three."] }));
    expect(await screen.findByRole("button", { name: "New one." })).toBeInTheDocument();
  });

  // Pins that a change the writer did not make never hides what they wrote: when the turn passes
  // under them the text stays, Add goes off, and a line says why. When the turn comes back, nothing is lost.
  it("keeps a half-written passage when the turn passes, and gives it back with the turn", async () => {
    const refetch = vi.fn<() => void>();
    const board = (view: typeof myTurn) => (
      <StoryBoard storyId="abc12" view={view} refreshFailed={false} refetch={refetch} />
    );
    const { rerender } = renderPage(board(myTurn));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your passage"), "The gate creaked");
    expect(screen.getByRole("button", { name: "Add to the story" })).toBeEnabled();
    expect(screen.queryByText(/Your turn passed/)).not.toBeInTheDocument();

    rerender(inTheme(board(someoneElsesTurn)));

    expect(screen.getByLabelText("Your passage")).toHaveValue("The gate creaked");
    expect(screen.getByRole("button", { name: "Add to the story" })).toBeDisabled();
    expect(screen.getByText("Your turn passed. It’s Sam’s turn.")).toHaveAttribute(
      "role",
      "status",
    );
    expect(screen.queryByRole("button", { name: "Suggest" })).not.toBeInTheDocument();

    rerender(inTheme(board(storyView({ participants: [ME], holderId: null, lastWriterId: ME }))));
    expect(screen.getByText("Your turn passed.")).toBeInTheDocument();

    rerender(inTheme(board(myTurn)));
    expect(screen.getByLabelText("Your passage")).toHaveValue("The gate creaked");
    expect(screen.queryByText(/Your turn passed/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add to the story" })).toBeEnabled();
  });

  // Pins that a passage being sent never shows as a passed turn: the live update can show the next
  // writer as holder before the send answers, while the draft still holds the sent text.
  it("shows no passed-turn line while the passage is still being sent", async () => {
    const send = inFlight();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockReturnValueOnce(send.response));
    const refetch = vi.fn<() => void>();
    const board = (view: typeof myTurn) => (
      <StoryBoard storyId="abc12" view={view} refreshFailed={false} refetch={refetch} />
    );
    const { rerender } = renderPage(board(myTurn));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your passage"), "The gate creaked");
    await user.click(screen.getByRole("button", { name: "Add to the story" }));

    rerender(inTheme(board(someoneElsesTurn)));

    expect(screen.queryByText(/Your turn passed/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Your passage")).not.toBeInTheDocument();
    send.finish(jsonResponse(201, {}));
  });

  it("offers no composer to a writer whose turn passed with nothing written", () => {
    const refetch = vi.fn<() => void>();
    const { rerender } = renderPage(
      inTheme(<StoryBoard storyId="abc12" view={myTurn} refreshFailed={false} refetch={refetch} />),
    );

    rerender(
      inTheme(
        <StoryBoard
          storyId="abc12"
          view={someoneElsesTurn}
          refreshFailed={false}
          refetch={refetch}
        />,
      ),
    );

    expect(screen.queryByLabelText("Your passage")).not.toBeInTheDocument();
    expect(screen.queryByText(/Your turn passed/)).not.toBeInTheDocument();
  });

  it("shows a send that failed on the network under the field", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError("offline")));
    renderBoard(myTurn);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Your passage"), "Hello");
    // ⌘↵ and Ctrl+Enter add the passage as the button does.
    await user.keyboard("{Control>}{Enter}{/Control}");

    const alert = await screen.findByText(/Can’t reach the server/);
    expect(alert).toHaveAttribute("role", "alert");
    expect(
      screen.getByLabelText("Your passage").compareDocumentPosition(alert) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add to the story" })).toBeEnabled();
  });

  it("joins a page notice and a failed refresh in the one page alert", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse(409, { error: "stale_turn" })),
    );
    renderBoard(myTurn, true);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Your passage"), "Hello");
    await user.click(screen.getByRole("button", { name: "Add to the story" }));

    const alert = await screen.findByText(/The story changed while you were writing/);
    expect(alert).toHaveAttribute("role", "alert");
    expect(alert).toHaveTextContent(/Couldn’t refresh the story\./);
    expect(screen.getAllByText(/Couldn’t refresh the story\./)).toHaveLength(1);
  });

  it("skips a holder, and says nothing was skipped when the turn had moved on", async () => {
    const staleSkip = inFlight();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockReturnValueOnce(staleSkip.response)
      .mockResolvedValueOnce(noContentResponse());
    vi.stubGlobal("fetch", fetchMock);
    const refetch = renderBoard(someoneElsesTurn);
    const user = userEvent.setup();

    await openSheet(user);
    await user.click(screen.getByRole("button", { name: "Skip Sam" }));
    expect(await screen.findByRole("button", { name: "Skipping…" })).toBeDisabled();
    staleSkip.finish(jsonResponse(409, { error: "stale_turn" }));
    const skipAlert = await screen.findByText(/nothing was skipped/);
    expect(skipAlert).toHaveAttribute("role", "alert");
    expect(
      screen.getByRole("button", { name: "Skip Sam" }).compareDocumentPosition(skipAlert) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(refetch).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "Skip Sam" }));
    await waitFor(() => {
      expect(refetch).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByText(/nothing was skipped/)).not.toBeInTheDocument();
    for (const call of [1, 2]) {
      expect(fetchMock).toHaveBeenNthCalledWith(
        call,
        "/api/stories/abc12/skip",
        expect.objectContaining({ body: JSON.stringify({ turnVersion: 5 }) }),
      );
    }
  });

  describe("leaving the story", () => {
    beforeEach(() => {
      dismissTo.mockClear();
      takeLeftStoryNote();
    });

    it("asks first, shows a failure on the page, then leaves and goes home", async () => {
      const failedLeave = inFlight();
      const offlineLeave = inFlight();
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockReturnValueOnce(failedLeave.response)
        .mockReturnValueOnce(offlineLeave.response)
        .mockResolvedValueOnce(noContentResponse());
      vi.stubGlobal("fetch", fetchMock);
      const refetch = vi.fn<() => void>();
      const { rerender } = renderPage(
        <StrictMode>
          <StoryBoard storyId="abc12" view={myTurn} refreshFailed={false} refetch={refetch} />
        </StrictMode>,
      );
      const user = userEvent.setup();

      // The sheet's button closes the sheet and opens the dialog on the page: the web sheet makes
      // everything outside itself inert, so a dialog inside or above it could not be pressed.
      const first = await openDialog(user);
      expect(screen.queryByRole("heading", { name: "The story" })).not.toBeInTheDocument();
      // StrictMode mounts, cleans up and mounts again; the dialog must survive that.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(first.dialog).toBeInTheDocument();
      expect(first.dialog).toHaveTextContent(
        "You’ll drop out of the turn order. If you leave, the turn passes to Kim.",
      );
      expect(first.dialog).toHaveTextContent("You can rejoin from the invite link.");

      await user.keyboard("{Escape}");
      await expectClosed();
      // Closing the dialog returns focus to the writers' row, which is where the sheet was opened from.
      expect(
        within(screen.getByRole("region", { name: "Turn" })).getByRole("button"),
      ).toHaveFocus();
      const second = await openDialog(user);
      await user.click(within(second.dialog).getByRole("button", { name: "Cancel" }));
      await expectClosed();
      expect(fetchMock).not.toHaveBeenCalled();

      const third = await openDialog(user);
      within(third.dialog).getByRole("button", { name: "Leave story" }).focus();
      await user.keyboard("{Enter}");
      await expectClosed();
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(await screen.findByText("Leaving…")).toHaveAttribute("role", "status");

      // A second confirm while the first request is in flight sends nothing.
      const whileLeaving = await openDialog(user);
      await user.click(within(whileLeaving.dialog).getByRole("button", { name: "Leave story" }));
      await expectClosed();
      expect(fetchMock).toHaveBeenCalledOnce();

      failedLeave.finish(jsonResponse(409, { error: "stale_turn" }));
      const failure = await screen.findByText(/The story changed just now\./);
      expect(failure).toHaveAttribute("role", "alert");
      expect(refetch).toHaveBeenCalledOnce();
      expect(dismissTo).not.toHaveBeenCalled();

      // Asking again forgets the failure it showed.
      const fourth = await openDialog(user);
      expect(screen.queryByText(/The story changed just now\./)).not.toBeInTheDocument();
      await user.click(within(fourth.dialog).getByRole("button", { name: "Leave story" }));
      await expectClosed();
      offlineLeave.fail(new TypeError("offline"));
      expect(await screen.findByText(/Can’t reach the server\./)).toHaveAttribute("role", "alert");
      expect(refetch).toHaveBeenCalledOnce();

      // The reload brought a story in which nobody else can take the turn.
      rerender(
        inTheme(
          <StrictMode>
            <StoryBoard
              storyId="abc12"
              view={storyView({
                participants: [ME, OTHER],
                holderId: ME,
                lastWriterId: OTHER,
                version: 4,
              })}
              refreshFailed={false}
              refetch={refetch}
            />
          </StrictMode>,
        ),
      );

      const reopened = await openDialog(user);
      expect(screen.queryByText(/Can’t reach the server\./)).not.toBeInTheDocument();
      expect(reopened.dialog).toHaveTextContent(
        "If you leave, no one else can take the turn, so the story will wait for someone to join.",
      );
      await user.click(within(reopened.dialog).getByRole("button", { name: "Leave story" }));

      await waitFor(() => {
        expect(dismissTo).toHaveBeenCalledWith("/");
      });
      expect(takeLeftStoryNote()).toBe(true);
      expect(fetchMock).toHaveBeenNthCalledWith(
        3,
        "/api/stories/abc12/leave",
        expect.objectContaining({ method: "POST", body: "{}" }),
      );
    });
  });
});

function renderBoard(
  view = someoneElsesTurn,
  refreshFailed = false,
  refetch = vi.fn<() => void>(),
) {
  renderPage(
    <StoryBoard storyId="abc12" view={view} refreshFailed={refreshFailed} refetch={refetch} />,
  );

  return refetch;
}

/** A request the test settles itself, so it can look at the screen while the request is in flight. */
function inFlight() {
  const { promise, resolve, reject } = Promise.withResolvers<Response>();

  return { response: promise, finish: resolve, fail: reject };
}

// The dialog's Cancel and Destructive parts carry an `aria-label` equal to their text, because
// Tamagui's `DialogClose` would otherwise name them "Dialog Close" (#26).
async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await openSheet(user);
  await user.click(screen.getByRole("button", { name: "Leave story" }));

  return { dialog: await screen.findByRole("alertdialog", { name: "Leave this story?" }) };
}

async function expectClosed() {
  await waitFor(() => {
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
}

/** Presses the writers' row, which opens the story sheet. */
async function openSheet(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    within(screen.getByRole("region", { name: "Turn" })).getByRole("button", {
      name: /turn$|^Waiting/,
    }),
  );
  await screen.findByRole("heading", { name: "The story" });
}
