import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { EARLY_PRESS_MS } from "../../client/hooks/useIgnoreEarlyPress";
import { ME, OTHER, THIRD, noContentResponse, storyView } from "../../client/testing/testFixtures";
import type { TurnAfterLeaving } from "../../client/logic/storyRules";
import type { StoryView } from "../../shared/api";
import { inTheme, letEarlyPressesPass, renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { LeaveDialog } from "./LeaveDialog";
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

const STAY = "Your passages stay in the story under your name. You’ll drop out of the turn order.";
const REJOIN = "You can rejoin from the invite link.";

// Pins the whole of what a writer is told before leaving: what happens to their passages, the turn
// and words not yet added.
it.each<{ turn: TurnAfterLeaving; hasDraft: boolean; says: string[] }>([
  {
    turn: { type: "waits" },
    hasDraft: true,
    says: [
      STAY,
      "No one else can take the turn, so the story will wait for someone to join.",
      "What you’ve written won’t be added.",
      REJOIN,
    ],
  },
  { turn: { type: "unchanged" }, hasDraft: false, says: [STAY, REJOIN] },
])("says what leaving means when the turn is $turn.type", async ({ turn, hasDraft, says }) => {
  renderPage(
    <LeaveDialog
      open
      turnAfterLeaving={turn}
      hasDraft={hasDraft}
      returnFocusTo={() => null}
      onLeave={() => undefined}
      onCancel={() => undefined}
    />,
  );

  expect(await screen.findByText(says.join(" "), { normalizer: (text) => text })).toBeVisible();
});

// Pins that each answer is heard as itself: agreeing must not also be taken as cancelling.
it("tells agreeing apart from cancelling", async () => {
  const onLeave = vi.fn<() => void>();
  const onCancel = vi.fn<() => void>();
  renderPage(
    <LeaveDialog
      open
      turnAfterLeaving={{ type: "unchanged" }}
      hasDraft={false}
      returnFocusTo={() => null}
      onLeave={onLeave}
      onCancel={onCancel}
    />,
  );
  const user = userEvent.setup();
  const question = await screen.findByRole("alertdialog");
  letEarlyPressesPass();

  await user.click(within(question).getByRole("button", { name: "Leave story" }));
  expect(onLeave).toHaveBeenCalledOnce();
  expect(onCancel).not.toHaveBeenCalled();
});

// Pins that the second press of a double click, which can land on either answer, leaves the
// question open and sends nothing. Without it a double click leaves the story, or closes what it
// opened. The wait starts as the question opens, long after the page did.
it("ignores a press on an answer in the question's first moment", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(noContentResponse());
  vi.stubGlobal("fetch", fetchMock);
  renderPage(board(samIsNext));
  const user = userEvent.setup();
  clock.mockReturnValue(5000);
  await user.click(screen.getByRole("button", { name: "Leave story" }));
  const question = await screen.findByRole("alertdialog");
  const agree = within(question).getByRole("button", { name: "Leave story" });

  await user.click(within(question).getByRole("button", { name: "Cancel" }));
  await user.click(agree);
  expect(question).toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();

  clock.mockReturnValue(5000 + EARLY_PRESS_MS);
  await user.click(agree);
  expect(fetchMock).toHaveBeenCalledOnce();
  clock.mockRestore();
  vi.unstubAllGlobals();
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
