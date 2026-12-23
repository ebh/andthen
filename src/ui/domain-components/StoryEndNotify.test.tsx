import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TurnAlertsState } from "../../client/services/turnAlerts";
import { ME, OTHER, THIRD, storyView } from "../../client/testing/testFixtures";
import { inTheme, renderPage } from "../testing/testRender";
import { StoryBoard } from "./StoryBoard";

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
  vi.useRealTimers();
});

const theirs = storyView({ participants: [ME, OTHER, THIRD], holderId: THIRD, lastWriterId: ME });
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
  it("shows that a reload is being tried", () => {
    alerts.state = off;
    vi.useFakeTimers();
    const refetch = vi.fn<() => void>();
    renderPage(board(true, refetch));
    expect(screen.queryByText(/You’re next/)).not.toBeInTheDocument();

    act(() => {
      screen.getByRole("button", { name: "Try again" }).click();
    });
    expect(refetch).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Trying…" })).toHaveAttribute("aria-busy", "true");

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByRole("button", { name: "Try again" })).toHaveAttribute("aria-busy", "false");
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
