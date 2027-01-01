import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TurnAlertsState } from "../../client/services/turnAlerts";
import { ME, OTHER, THIRD, storyView } from "../../client/testing/testFixtures";
import { holderOf, inTheme, renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { StoryBoard } from "./StoryBoard";

const layout = await vi.hoisted(async () =>
  (await import("../testing/testScreen")).installLayout(),
);
const alerts = vi.hoisted((): { state: TurnAlertsState; turnOn: () => Promise<void> } => ({
  state: { type: "unavailable" },
  turnOn: vi.fn<() => Promise<void>>(),
}));

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/turnAlerts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../client/services/turnAlerts")>()),
  useTurnAlerts: () => ({
    state: alerts.state,
    turnOn: alerts.turnOn,
    turnOff: () => Promise.resolve(true),
  }),
}));

afterEach(() => {
  vi.clearAllMocks();
  setViewport(0, 0);
});

const theirs = storyView({ participants: [ME, OTHER, THIRD], holderId: THIRD, lastWriterId: ME });
const alone = storyView({ participants: [ME], holderId: null, lastWriterId: ME });
const off: TurnAlertsState = { type: "ready", on: false, busy: false, failed: false };
const OFFER = "Notify me when it’s my turn";

function board(refreshFailed = false, refetch: () => void = () => undefined, view = theirs) {
  return (
    <StoryBoard
      onAnsweredLate={() => undefined}
      storyId="abc12"
      view={view}
      refreshFailed={refreshFailed}
      refetch={refetch}
    />
  );
}

describe("the end of a story where it is someone else's turn", () => {
  // Pins the offer made while a writer waits: asked once, not twice while the browser works, a
  // failure said, and a thank-you only to someone who asked here.
  it("offers to tell the writer when the turn comes", async () => {
    alerts.state = off;
    const { rerender } = renderPage(board());
    const user = userEvent.setup();
    const show = (state: TurnAlertsState) => {
      alerts.state = state;
      rerender(inTheme(board()));
    };
    expect(screen.getByText(/You’re next\./)).toHaveTextContent("It’s Kim’s turn. You’re next.");

    await user.click(screen.getByRole("button", { name: OFFER }));
    expect(alerts.turnOn).toHaveBeenCalledOnce();
    show({ ...off, busy: true });
    await user.click(screen.getByRole("button", { name: "Turning on…" }));
    expect(alerts.turnOn).toHaveBeenCalledOnce();
    show({ ...off, failed: true });
    expect(screen.getByRole("alert")).toHaveTextContent("couldn’t be turned on");

    show({ ...off, on: true });
    expect(screen.queryByRole("button", { name: OFFER })).not.toBeInTheDocument();
    expect(screen.getByText("You’ll be told when it’s your turn.")).toBeInTheDocument();
  });

  it.each([
    { name: "they are on already", state: { ...off, on: true } },
    { name: "they cannot be had", state: { type: "unavailable" } as const },
  ])("says nothing about notifications when $name", ({ state }) => {
    alerts.state = state;
    renderPage(board());

    expect(screen.queryByRole("button", { name: OFFER })).not.toBeInTheDocument();
    expect(screen.queryByText(/You’ll be told/)).not.toBeInTheDocument();
  });

  // Pins that a retry shows it is trying, then offers itself again if nothing changed.
  it("shows that a reload is being tried", async () => {
    alerts.state = off;
    const refetch = vi.fn<() => void>();
    renderPage(board(true, refetch));
    expect(screen.queryByText(/You’re next/)).not.toBeInTheDocument();

    act(() => {
      screen.getByRole("button", { name: "Try again" }).click();
    });
    expect(refetch).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Trying…" })).toHaveAttribute("aria-busy", "true");

    // Real timers: fake ones would stop the layout loop the last test in this file waits on.
    await waitFor(
      () => {
        expect(screen.getByRole("button", { name: "Try again" })).toHaveAttribute(
          "aria-busy",
          "false",
        );
      },
      { timeout: 3000 },
    );
  });

  it("says how far off the reader's turn is", () => {
    alerts.state = { type: "unavailable" };
    const four = storyView({
      participants: [ME, OTHER, THIRD, "p-4"],
      holderId: OTHER,
      lastWriterId: ME,
    });

    renderPage(board(false, undefined, four));

    expect(screen.getByText(/turns away/)).toHaveTextContent("Yours is 3 turns away.");
  });
});

describe("the end of a story nobody else has joined", () => {
  // Pins that a writer waiting alone gets the offer, after the invite. Without it, the person most
  // likely to close the app is never asked. The check at load shows nothing, because it may find
  // notifications on, and the confirmation survives the first person joining.
  it("offers to tell the writer when the turn comes, after the invite", async () => {
    alerts.state = { type: "unavailable" };
    const { rerender } = renderPage(board(false, undefined, alone));
    const user = userEvent.setup();
    const show = (state: TurnAlertsState, view = alone) => {
      alerts.state = state;
      rerender(inTheme(board(false, undefined, view)));
    };
    const invite = screen.getByRole("button", { name: "Copy invite link" });
    expect(screen.queryByRole("button", { name: OFFER })).not.toBeInTheDocument();
    show({ ...off, busy: true });
    expect(screen.queryByRole("button", { name: "Turning on…" })).not.toBeInTheDocument();
    show({ ...off, on: true });
    expect(screen.queryByRole("button", { name: OFFER })).not.toBeInTheDocument();
    expect(screen.queryByText(/You’ll be told/)).not.toBeInTheDocument();

    show(off);
    const offer = screen.getByRole("button", { name: OFFER });
    expect(invite.compareDocumentPosition(offer)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // Side by side where there is room, and one above the other where there is not.
    for (const [width, height] of [
      [834, 1210],
      [844, 390],
    ] as const) {
      act(() => {
        setViewport(width, height);
      });
      expect(holderOf(offer)).toBe(holderOf(invite));
      expect(holderOf(invite)).toHaveStyle({ flexDirection: "row", flexWrap: "wrap" });
    }
    layout.place(screen.getByText(OFFER).parentElement ?? offer, { height: 20, width: 210 });
    await act(() => layout.settle());
    await user.click(offer);
    expect(alerts.turnOn).toHaveBeenCalledOnce();
    show({ ...off, busy: true });
    // Its shorter label leaves it the width it had, so it stays on the line it was pressed on.
    expect(screen.getByText("Turning on…").parentElement).toHaveStyle({ minWidth: "210px" });
    show({ ...off, failed: true });
    expect(screen.getByRole("alert")).toHaveTextContent("couldn’t be turned on");

    show({ ...off, on: true });
    expect(screen.getByText("You’ll be told when it’s your turn.")).toBeInTheDocument();
    show({ ...off, on: true }, theirs);
    expect(screen.getByText(/You’re next\./)).toBeInTheDocument();
    expect(screen.getByText("You’ll be told when it’s your turn.")).toBeInTheDocument();
  });
});
