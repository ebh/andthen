import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ME,
  OTHER,
  THIRD,
  userIdOf,
  jsonResponse,
  noContentResponse,
  storyView,
} from "../../client/testing/testFixtures";
import { StoryBoard } from "./StoryBoard";
import { fakeBlocks, inTheme, renderPage, answerableQuestion } from "../testing/testRender";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);

// Its own test covers when it saves; a page that has no size here has no passage on screen.
const reach = vi.hoisted(() => vi.fn<(storyId: string, passageId: string) => void>());
vi.mock("../../client/services/lastReadPassage", () => ({ lastReadPassage: { reach } }));

// A shared CI runner under coverage runs the long flows here about ten times slower than a laptop,
// which can pass the 5s default.
vi.setConfig({ testTimeout: 15_000 });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const alone = storyView({ participants: [ME], holderId: null, lastWriterId: ME });
const someoneElsesTurn = storyView({
  participants: [ME, OTHER, THIRD],
  holderId: OTHER,
  lastWriterId: THIRD,
  version: 5,
});
const myTurn = storyView({ participants: [ME, OTHER, THIRD], holderId: ME, lastWriterId: OTHER });
const myTurnReloaded = { ...myTurn, turn: { ...myTurn.turn, version: myTurn.turn.version + 1 } };
const kimsTurn = storyView({
  participants: [ME, OTHER, THIRD],
  holderId: THIRD,
  lastWriterId: OTHER,
  version: 6,
});

vi.mock("../shell/AboveKeyboard", async () => {
  const { createElement } = await import("react");

  return {
    AboveKeyboard: ({ children }: { children: ReactNode }) =>
      createElement("div", { "data-testid": "above-keyboard" }, children),
  };
});

describe("StoryBoard", () => {
  // Pins that what lifts the bar is on the page before the bar is. The bar arrives as "Write your
  // passage" opens the keyboard, and what mounts then never hears where the keyboard is, so on iOS
  // the bar would sit behind it.
  it("has the keyboard lift ready before the bar arrives", async () => {
    const refetch = vi.fn<() => void>();
    const page = (view: typeof myTurn) =>
      inTheme(
        <StoryBoard
          onAnsweredLate={() => undefined}
          storyId="abc12"
          view={view}
          refreshFailed={false}
          refetch={refetch}
        />,
      );
    const { rerender } = render(page(someoneElsesTurn));

    const lift = screen.getByTestId("above-keyboard");
    expect(within(lift).queryByRole("button")).not.toBeInTheDocument();

    rerender(page(myTurn));
    await userEvent.setup().click(screen.getByRole("button", { name: "Write your passage" }));

    expect(screen.getByTestId("above-keyboard")).toBe(lift);
    expect(within(lift).getByRole("button", { name: "Add to the story" })).toBeInTheDocument();
  });

  it("shows a lone writer the invite button, and says when the link was copied", async () => {
    renderBoard(alone);
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValueOnce();

    expect(turnBar()).toHaveTextContent("Waitingfor someone to join");
    expect(screen.getByText(/Nobody else has joined yet/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Your passage")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Copy invite link" }));
    expect(await screen.findAllByText("Link copied.")).not.toHaveLength(0);
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/abc12`);
  });

  it("shows someone else's turn, offers no writing, and retries a failed reload", async () => {
    const refetch = renderBoard(someoneElsesTurn, true);
    const user = userEvent.setup();

    expect(turnBar()).toHaveTextContent("Sam’s turn");
    expect(screen.queryByLabelText("Your passage")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Suggest" })).not.toBeInTheDocument();
    expect(screen.getByText(/Couldn’t refresh the story\./)).toHaveAttribute("role", "alert");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledOnce();

    const details = await openDetails(user);
    expect(details).toHaveTextContent(/It’s .?Sam.?’s turn · .*left/);
    const order = within(details).getByRole("group", { name: "Turn order" });
    expect(order.textContent.replaceAll(/[\u2066-\u2069]/g, "")).toBe(
      "SSamHas the turnKKimNextMMe (you)",
    );
  });

  // Pins that a failed block list says so and can be asked for again, and that a reader whose story
  // holds nobody else's words is not told about it.
  it("offers to load the list of blocks again only when it hides something", async () => {
    const tryAgain = vi.fn<() => void>();
    const { rerender } = renderPage(
      <StoryBoard
        onAnsweredLate={() => undefined}
        storyId="abc12"
        view={someoneElsesTurn}
        refreshFailed={false}
        refetch={() => undefined}
      />,
      fakeBlocks({ status: "failed", tryAgain }),
    );

    const failure = screen.getByText(/Couldn’t load who you’ve blocked/);
    expect(failure).toHaveAttribute("role", "alert");
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    expect(tryAgain).toHaveBeenCalledOnce();

    const mine = someoneElsesTurn.passages.map((passage) => ({
      ...passage,
      authorId: userIdOf(ME),
    }));
    rerender(
      inTheme(
        <StoryBoard
          onAnsweredLate={() => undefined}
          storyId="abc12"
          view={{ ...someoneElsesTurn, passages: mine }}
          refreshFailed={false}
          refetch={() => undefined}
        />,
        fakeBlocks({ status: "failed", tryAgain }),
      ),
    );
    expect(screen.queryByText(/Couldn’t load who you’ve blocked/)).not.toBeInTheDocument();

    // One passage of somebody else's is enough, and a list that loaded needs no notice.
    const mixed = [...mine, ...someoneElsesTurn.passages.slice(0, 1)];
    const shown = { ...someoneElsesTurn, passages: mixed };
    rerender(inTheme(board(shown), fakeBlocks({ status: "failed", tryAgain })));
    expect(screen.getByText(/Couldn’t load who you’ve blocked/)).toBeInTheDocument();
    rerender(inTheme(board(shown), fakeBlocks()));
    expect(screen.queryByText(/Couldn’t load who you’ve blocked/)).not.toBeInTheDocument();
  });

  // Pins that a writer whose turn ran out is not told twice whose turn it is: their field says so.
  it("says only that the blocks failed under a draft whose turn has passed", async () => {
    const { passages } = someoneElsesTurn;
    const people = { participants: [ME, OTHER, THIRD], lastWriterId: THIRD };
    const blocks = fakeBlocks({ status: "failed" });
    const { rerender } = renderPage(
      board({ ...storyView({ ...people, holderId: ME }), passages }),
      blocks,
    );
    await userEvent.setup().type(screen.getByLabelText("Your passage"), "Half a line");

    rerender(inTheme(board({ ...storyView({ ...people, holderId: OTHER }), passages }), blocks));

    const end = screen.getByText(/Couldn’t load who you’ve blocked/).parentElement?.parentElement;
    expect(screen.getByLabelText("Your passage")).toHaveValue("Half a line");
    expect(end?.textContent).toMatch(/passages are hidden\.Try again$/);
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
      .mockReturnValueOnce(goodSend.response);
    vi.stubGlobal("fetch", fetchMock);
    const refetch = vi.fn<() => void>();
    const strictBoard = (view: typeof myTurn) => <StrictMode>{board(view, refetch)}</StrictMode>;
    const { container, rerender } = renderPage(strictBoard(myTurn));
    const user = userEvent.setup();
    const field = screen.getByLabelText("Your passage");
    expect(field).not.toHaveFocus();
    await user.click(field);

    // Counting is validation.test.ts's; this checks the screen shows one count and the over-limit state.
    await user.paste("x".repeat(280));
    expect(screen.getByText("0 left")).toBeInTheDocument();
    await user.type(field, "x");
    expect(screen.getByText("1 over")).toBeInTheDocument();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription("1 over");
    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(fetchMock).not.toHaveBeenCalled();
    await user.clear(field);
    await user.type(field, "My own words");

    await user.click(screen.getByRole("button", { name: "Suggest" }));
    expect(await screen.findByRole("heading", { name: "Suggestions" })).toBeInTheDocument();
    suggestionsRequest.finish(jsonResponse(200, { suggestions: [hostile, "Two.", "Three."] }));
    expect(await screen.findByRole("button", { name: hostile })).toBeInTheDocument();
    expect(container.querySelector("img, b")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Two." }));
    await waitFor(() => {
      expect(field).toHaveFocus();
    });
    expect(field).toHaveValue("Two.");
    expect(screen.queryByRole("heading", { name: "Suggestions" })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Bring back your words" }));
    expect(field).toHaveValue("My own words");
    expect(screen.queryByRole("button", { name: "Bring back your words" })).not.toBeInTheDocument();

    const newParagraph = screen.getByRole("checkbox", { name: "New paragraph" });
    await user.click(newParagraph);
    expect(newParagraph).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Add to the story" }));
    // Busy is not "not ready": the button stays enabled at full strength.
    const adding = await screen.findByRole("button", { name: "Adding…" });
    expect(adding).toHaveAttribute("aria-busy", "true");
    expect(adding).toBeEnabled();
    // A suggestion asked for now would come back to words that are already on their way.
    expect(screen.getByRole("button", { name: "Suggest" })).toBeDisabled();
    staleSend.finish(jsonResponse(409, { error: "stale_turn" }));
    expect(await screen.findByText(/The story changed/)).toHaveAttribute("role", "alert");
    expect(field).toHaveValue("My own words");
    expect(refetch).toHaveBeenCalledOnce();
    // The story it asked for has a later turn version, and must not take the reason away.
    rerender(inTheme(strictBoard(myTurnReloaded)));
    expect(screen.getByText(/The story changed/)).toHaveAttribute("role", "alert");
    expect(screen.getByRole("button", { name: "Suggest" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Add to the story" }));
    expect(await screen.findByRole("button", { name: "Adding…" })).toBeEnabled();
    expect(screen.queryByText(/The story changed/)).not.toBeInTheDocument();
    rejectedSend.finish(jsonResponse(400, { error: "text_not_allowed" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Part of it breaks the rules.");
    expect(field).toHaveValue("My own words");
    expect(refetch).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "Add to the story" }));
    goodSend.finish(jsonResponse(201, { passageId: "added" }));
    await waitFor(() => {
      expect(refetch).toHaveBeenCalledTimes(2);
    });
    // The Worker leaves an author's own place where it was, so the page moves it.
    expect(reach).toHaveBeenLastCalledWith("abc12", "added");
    expect(fetchMock).toHaveBeenNthCalledWith(
      4,
      "/api/stories/abc12/passages",
      expect.objectContaining({
        body: JSON.stringify({
          text: "My own words",
          turnVersion: myTurnReloaded.turn.version,
          startsParagraph: true,
        }),
      }),
    );

    // The words stay in the field until the story that holds them has arrived.
    expect(field).toHaveValue("My own words");
    rerender(
      inTheme(
        strictBoard({
          ...someoneElsesTurn,
          passages: [
            ...someoneElsesTurn.passages,
            {
              id: "added",
              authorId: userIdOf(ME),
              authorName: "Me",
              text: "My own words",
              startsParagraph: true,
              createdAt: 1,
            },
          ],
        }),
      ),
    );
    expect(screen.queryByLabelText("Your passage")).not.toBeInTheDocument();
    expect(screen.getByText("My own words")).toBeInTheDocument();
    // Once on the page and once for a screen reader, whose place moves on from the field that went.
    const [line, spoken] = screen.getAllByText(/^Added\./);
    expect(spoken).toHaveAttribute("role", "status");
    expect(line?.closest("[tabindex='-1']")).toHaveFocus();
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
    const { rerender } = renderPage(board(myTurn));
    const user = userEvent.setup();

    await user.click(screen.getByLabelText("Your passage"));
    await user.click(screen.getByRole("button", { name: "Suggest" }));
    rerender(inTheme(board(someoneElsesTurn)));
    rerender(inTheme(board(myTurn)));
    await user.click(await screen.findByLabelText("Your passage"));
    await user.click(screen.getByRole("button", { name: "Suggest" }));

    lateRequest.finish(jsonResponse(200, { suggestions: ["Old one.", "Old two.", "Old three."] }));
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(screen.queryByRole("button", { name: "Old one." })).not.toBeInTheDocument();

    freshRequest.finish(jsonResponse(200, { suggestions: ["New one.", "New two.", "New three."] }));
    expect(await screen.findByRole("button", { name: "New one." })).toBeInTheDocument();
  });

  // Pins that a change the writer did not make never hides what they wrote: when the turn passes
  // under them the text stays, and a line says why. It also outlives the page, for the next turn.
  it("keeps a half-written passage when the turn passes, and after the page closes", async () => {
    const { rerender, unmount } = renderPage(board(myTurn));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your passage"), "The gate creaked");
    expect(screen.queryByText(/Your text is kept/)).not.toBeInTheDocument();

    rerender(inTheme(board(someoneElsesTurn)));
    expect(screen.getByLabelText("Your passage")).toHaveValue("The gate creaked");
    expect(screen.getByText(/Your text is kept for your next turn\./)).toHaveAttribute(
      "role",
      "status",
    );
    expect(screen.queryByRole("button", { name: "Suggest" })).not.toBeInTheDocument();

    unmount();
    renderPage(board(myTurn));
    expect(screen.getByLabelText("Your passage")).toHaveValue("The gate creaked");
    expect(screen.queryByText(/Your text is kept/)).not.toBeInTheDocument();
  });

  // Pins that a passage being sent never shows as a lost turn: the live update can show the next
  // writer as holder before the send answers, while the draft still holds the sent text.
  it("shows no lost-turn line while the passage is still being sent", async () => {
    const send = inFlight();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockReturnValueOnce(send.response));
    const { rerender } = renderPage(board(myTurn));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your passage"), "The gate creaked");
    await user.click(screen.getByRole("button", { name: "Add to the story" }));

    rerender(inTheme(board(someoneElsesTurn)));

    expect(screen.queryByText(/Your text is kept/)).not.toBeInTheDocument();
    send.finish(jsonResponse(201, { passageId: "added" }));
  });

  it("offers no field to a writer whose turn passed with nothing written", () => {
    const { rerender } = renderPage(board(myTurn));

    rerender(inTheme(board(someoneElsesTurn)));

    expect(screen.queryByLabelText("Your passage")).not.toBeInTheDocument();
    expect(screen.queryByText(/Your text is kept/)).not.toBeInTheDocument();
  });

  it("shows a send that failed on the network, and leaves the text to send again", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError("offline")));
    renderBoard(myTurn);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Your passage"), "Hello");
    // ⌘↵ and Ctrl+Enter add the passage as the button does.
    await user.keyboard("{Control>}{Enter}{/Control}");

    expect(await screen.findByText(/^Couldn’t add your passage\./)).toHaveAttribute(
      "role",
      "alert",
    );
    expect(screen.getByLabelText("Your passage")).toHaveValue("Hello");
    expect(screen.getByRole("button", { name: "Add to the story" })).toBeEnabled();
  });

  it("forgets the text once the story shows it was added and only the reply was lost", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError("offline")));
    const { rerender } = renderPage(board(myTurn));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your passage"), "Hello");
    await user.click(screen.getByRole("button", { name: "Add to the story" }));
    await screen.findByText(/^Couldn’t add your passage\./);

    const added = {
      id: "c2",
      authorId: userIdOf(ME),
      authorName: "Me",
      text: "Hello",
      startsParagraph: false,
      createdAt: 2,
    };
    rerender(
      inTheme(board({ ...someoneElsesTurn, passages: [...someoneElsesTurn.passages, added] })),
    );

    expect(screen.queryByLabelText("Your passage")).not.toBeInTheDocument();
    expect(screen.queryByText(/^Couldn’t add your passage\./)).not.toBeInTheDocument();
    expect(screen.queryByText(/Your text is kept/)).not.toBeInTheDocument();
  });

  // Pins that a session which ends without a press of "Sign out" shares no draft, and costs its
  // writer nothing.
  it("shows a draft only to the person who wrote it, who finds it again on return", async () => {
    const { unmount } = renderPage(board(myTurn));
    await userEvent.setup().type(screen.getByLabelText("Your passage"), "Mine alone");
    unmount();

    const next = storyView({ participants: [ME, OTHER, THIRD], holderId: OTHER, lastWriterId: ME });
    const { unmount: signOff } = renderPage(board({ ...next, me: OTHER }));
    expect(screen.getByLabelText("Your passage")).toHaveValue("");
    signOff();

    renderPage(board(myTurn));
    expect(screen.getByLabelText("Your passage")).toHaveValue("Mine alone");
  });

  it("asks before it skips a holder, and says nothing was skipped when the turn had moved on", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(409, { error: "stale_turn" }));
    vi.stubGlobal("fetch", fetchMock);
    const refetch = vi.fn<() => void>();
    const { rerender } = renderPage(board(someoneElsesTurn, refetch));
    const user = userEvent.setup();

    const ask = async () => {
      await user.click(
        within(await openDetails(user)).getByRole("button", { name: /^Skip .?Sam.?’s turn$/ }),
      );

      return answerableQuestion();
    };
    await user.click(within(await ask()).getByRole("button", { name: "Cancel" }));
    expect(fetchMock).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: "Close" }));

    await user.click(within(await ask()).getByRole("button", { name: /^Skip/ }));
    expect(await screen.findAllByText(/nothing was skipped/)).not.toHaveLength(0);
    expect(refetch).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "/api/stories/abc12/skip",
      expect.objectContaining({ body: JSON.stringify({ turnVersion: 5 }) }),
    );
    // The story it asked for has a later turn version, and must not take the notice away.
    rerender(inTheme(board(kimsTurn, refetch)));
    expect(turnBar()).toHaveTextContent("Kim’s turn");
    // The line a screen reader hears stays anyway, so this looks for the one on the page.
    expect(
      screen.getByText(/nothing was skipped/, { ignore: "[role='status']" }),
    ).toBeInTheDocument();
  });

  it("asks before it leaves, shows a failure on the page, then forgets the draft with the story", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(jsonResponse(403, { error: "not_participant" }))
      .mockResolvedValueOnce(noContentResponse());
    vi.stubGlobal("fetch", fetchMock);
    const refetch = vi.fn<() => void>();
    const { unmount } = renderPage(<StrictMode>{board(myTurn, refetch)}</StrictMode>);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your passage"), "Unsent");

    const ask = async () => {
      await user.click(
        within(await openDetails(user)).getByRole("button", { name: "Leave story" }),
      );

      return answerableQuestion("Leave this story?");
    };
    const question = await ask();
    expect(question).toHaveTextContent(/The turn passes to .?Kim/);
    await user.click(within(question).getByRole("button", { name: /^Leave/ }));
    expect(await screen.findAllByText(/Can’t reach the server\./)).not.toHaveLength(0);
    expect(refetch).not.toHaveBeenCalled();

    // A refusal that means the page is out of date loads the story again.
    await user.click(within(await ask()).getByRole("button", { name: /^Leave/ }));
    await waitFor(() => {
      expect(refetch).toHaveBeenCalledOnce();
    });
    await user.click(within(await ask()).getByRole("button", { name: /^Leave/ }));
    await waitFor(() => {
      expect(refetch).toHaveBeenCalledTimes(2);
    });
    unmount();
    renderPage(board(myTurn));
    expect(screen.getByLabelText("Your passage")).toHaveValue("");
  });

  // Pins that a writer mid-turn, whose page otherwise ends at their field, is still told that what
  // they see may be out of date.
  it("tells a writer mid-turn that the story could not be refreshed", () => {
    renderPage(
      <StoryBoard
        onAnsweredLate={() => undefined}
        storyId="abc12"
        view={myTurn}
        refreshFailed
        refetch={() => undefined}
      />,
    );

    expect(screen.getByText(/Couldn’t refresh the story\./)).toHaveAttribute("role", "alert");
  });

  it("names a passage's author when it is pressed", async () => {
    renderBoard(someoneElsesTurn);
    const user = userEvent.setup();
    const [first] = someoneElsesTurn.passages;
    if (first === undefined) {
      throw new Error("The story has no passages");
    }

    expect(screen.queryByRole("button", { name: /^More/ })).not.toBeInTheDocument();
    await user.click(screen.getByText(first.text));
    expect(await screen.findByRole("group", { name: "Who wrote this" })).toHaveTextContent(
      first.authorName,
    );
  });

  describe("the author's bar above a field being written in", () => {
    // Pins that the bar neither remounts nor moves: letting go of a menu that moved chose "Block".
    it("opens its menu at the first press, and stays where it is", async () => {
      const { user, bar } = await pickWhileWriting();

      await user.click(within(bar).getByRole("button", { name: /^More for/ }));

      expect(await screen.findByRole("menuitem", { name: /^Block/ })).toBeInTheDocument();
      expect(bar).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Add to the story", hidden: true }),
      ).toBeInTheDocument();
    });

    it("closes at the first press, and leaves the writer in the field", async () => {
      const { user, field, bar } = await pickWhileWriting();

      await user.click(within(bar).getByRole("button", { name: "Close" }));

      expect(bar).not.toBeInTheDocument();
      expect(field).toHaveFocus();
    });
  });
});

async function pickWhileWriting() {
  renderBoard(myTurn);
  const user = userEvent.setup();
  const field = screen.getByLabelText("Your passage");
  const passage = myTurn.passages.find(({ authorId }) => authorId !== myTurn.me);
  if (passage === undefined) {
    throw new Error("Nobody else has written");
  }
  await user.click(field);
  await user.click(screen.getByText(passage.text));
  expect(field).toHaveFocus();

  return { user, field, bar: await screen.findByRole("group", { name: "Who wrote this" }) };
}

function board(view: typeof myTurn, refetch: () => void = () => undefined) {
  return (
    <StoryBoard
      onAnsweredLate={() => undefined}
      storyId="abc12"
      view={view}
      refreshFailed={false}
      refetch={refetch}
    />
  );
}

function renderBoard(
  view = someoneElsesTurn,
  refreshFailed = false,
  refetch = vi.fn<() => void>(),
) {
  renderPage(
    <StoryBoard
      onAnsweredLate={() => undefined}
      storyId="abc12"
      view={view}
      refreshFailed={refreshFailed}
      refetch={refetch}
    />,
  );

  return refetch;
}

function turnBar(): HTMLElement {
  return screen.getByRole("button", { name: /Story details$/ });
}

async function openDetails(user: ReturnType<typeof userEvent.setup>) {
  await user.click(turnBar());

  return screen.findByRole("dialog");
}

/** A request the test settles itself, so it can look at the screen while the request is in flight. */
function inFlight() {
  const { promise, resolve, reject } = Promise.withResolvers<Response>();

  return { response: promise, finish: resolve, fail: reject };
}
