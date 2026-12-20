// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { TurnAlertsState } from "../../client/services/turnAlerts";
import { renderPage } from "../testing/testRender";
import { TurnAlertsSwitch } from "./TurnAlertsSwitch";

interface FakeAlerts {
  state: TurnAlertsState;
  turnOn: () => Promise<void>;
  turnOff: () => Promise<boolean>;
}

const alerts = vi.hoisted((): FakeAlerts => ({
  state: { type: "unavailable" },
  turnOn: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  turnOff: vi.fn<() => Promise<boolean>>().mockResolvedValue(true),
}));

vi.mock("../../client/services/turnAlerts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../client/services/turnAlerts")>()),
  useTurnAlerts: () => ({ state: alerts.state, turnOn: alerts.turnOn, turnOff: alerts.turnOff }),
}));

// Stands in for the platform file Metro picks in a store app.
vi.mock(
  "../../client/platform/platformTurnAlertsMessages",
  async () => await import("../../client/platform/platformTurnAlertsMessages.native"),
);

const off: TurnAlertsState = { type: "ready", on: false, busy: false, failed: false };

function renderNative(state: TurnAlertsState) {
  alerts.state = state;

  return renderPage(<TurnAlertsSwitch />);
}

describe("TurnAlertsSwitch in a store app", () => {
  it("shows nothing where alerts can't come, and has no home screen to point to", () => {
    renderNative({ type: "unavailable" });
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();

    renderNative({ type: "needs_install" });
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByText(/Home Screen/)).not.toBeInTheDocument();
  });

  it("turns alerts on from the switch", async () => {
    renderNative(off);
    await userEvent.click(screen.getByRole("switch"));

    expect(alerts.turnOn).toHaveBeenCalledTimes(1);
    expect(alerts.turnOff).not.toHaveBeenCalled();
  });

  it("turns alerts off from the switch", async () => {
    renderNative({ type: "ready", on: true, busy: false, failed: false });
    await userEvent.click(screen.getByRole("switch"));

    expect(alerts.turnOff).toHaveBeenCalledTimes(1);
  });

  it("points to Settings when notifications are blocked", () => {
    renderNative({ type: "blocked" });
    expect(screen.getByText(/Turn them on in Settings/)).toBeInTheDocument();
    expect(screen.getByRole("switch")).toBeDisabled();
  });

  it("says turning on failed", () => {
    renderNative({ type: "ready", on: false, busy: false, failed: true });
    expect(screen.getByRole("alert")).toHaveTextContent("couldn’t be turned on");
  });

  it("says turning off failed when it was on", () => {
    renderNative({ type: "ready", on: true, busy: false, failed: true });
    expect(screen.getByRole("alert")).toHaveTextContent("couldn’t be turned off");
  });
});
