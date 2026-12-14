// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TurnAlertsState } from "../client/turnAlerts";
import { inTheme, renderPage } from "./testRender";
import { TurnAlertsSwitch } from "./TurnAlertsSwitch";
import { TurnAlertsSwitch as NativeTurnAlertsSwitch } from "./TurnAlertsSwitch.native";

interface FakeAlerts {
  state: TurnAlertsState;
  turnOn: () => Promise<void>;
  turnOff: () => Promise<boolean>;
}

const alerts = vi.hoisted((): FakeAlerts => ({
  state: { type: "unavailable" },
  turnOn: vi.fn<() => Promise<void>>(),
  turnOff: vi.fn<() => Promise<boolean>>(),
}));

vi.mock("../client/turnAlerts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../client/turnAlerts")>()),
  useTurnAlerts: () => ({ state: alerts.state, turnOn: alerts.turnOn, turnOff: alerts.turnOff }),
}));

const off: TurnAlertsState = { type: "ready", on: false, busy: false, failed: false };
const SWITCH = { name: "Notify me when it’s my turn" };

// The hook is the browser's push state; a test moves it on and renders again, as a state change would.
function renderAlerts(state: TurnAlertsState) {
  alerts.state = state;
  const { rerender } = renderPage(<TurnAlertsSwitch />);

  return (next: TurnAlertsState) => {
    alerts.state = next;
    rerender(inTheme(<TurnAlertsSwitch />));
  };
}

beforeEach(() => {
  vi.mocked(alerts.turnOn).mockResolvedValue(undefined);
  vi.mocked(alerts.turnOff).mockResolvedValue(true);
});

describe("TurnAlertsSwitch", () => {
  it("offers no switch where alerts are unavailable, asks an iPhone in a tab to install, and explains a block", () => {
    const show = renderAlerts({ type: "unavailable" });
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByText(/notif/i)).not.toBeInTheDocument();

    show({ type: "needs_install" });
    expect(
      screen.getByText(
        "To get notified, add this app to your Home Screen: tap Share (under ⋯ on newer iPhones), then Add to Home Screen.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();

    show({ type: "blocked" });
    expect(screen.getByRole("switch", SWITCH)).toBeDisabled();
    expect(screen.getByRole("switch", SWITCH)).not.toBeChecked();
    expect(screen.getByText(/blocked in this browser’s settings/)).toBeInTheDocument();
    expect(screen.queryByText(/Home Screen/)).not.toBeInTheDocument();
  });

  it("turns alerts on and off, and locks the switch while the browser works", async () => {
    const user = userEvent.setup();
    const show = renderAlerts(off);
    expect(screen.getByRole("switch", SWITCH)).not.toBeChecked();
    expect(screen.getByRole("switch", SWITCH)).toBeEnabled();
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
    expect(screen.queryByText(/blocked/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("switch", SWITCH));
    expect(alerts.turnOn).toHaveBeenCalledTimes(1);
    expect(alerts.turnOff).not.toHaveBeenCalled();

    show({ ...off, busy: true });
    expect(screen.getByRole("switch", SWITCH)).toBeDisabled();
    await user.click(screen.getByRole("switch", SWITCH));
    expect(alerts.turnOn).toHaveBeenCalledTimes(1);

    show({ ...off, on: true });
    expect(screen.getByRole("switch", SWITCH)).toBeChecked();
    expect(screen.getByRole("switch", SWITCH)).toBeEnabled();

    await user.click(screen.getByRole("switch", SWITCH));
    expect(alerts.turnOff).toHaveBeenCalledTimes(1);
    expect(alerts.turnOn).toHaveBeenCalledTimes(1);

    show({ ...off, on: true, busy: true });
    expect(screen.getByRole("switch", SWITCH)).toBeDisabled();
  });

  it("says in an alert when turning on or off failed, and leaves the switch usable", () => {
    const show = renderAlerts({ ...off, failed: true });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Notifications couldn’t be turned on in this browser. Try again.",
    );
    expect(screen.getByRole("switch", SWITCH)).not.toBeChecked();
    expect(screen.getByRole("switch", SWITCH)).toBeEnabled();

    show({ ...off, on: true, failed: true });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Notifications couldn’t be turned off in this browser. Try again.",
    );
    expect(screen.getByRole("switch", SWITCH)).toBeChecked();
    expect(screen.getByRole("switch", SWITCH)).toBeEnabled();

    show({ ...off, on: true });
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
  });
});

function renderNative(state: TurnAlertsState) {
  alerts.state = state;

  return renderPage(<NativeTurnAlertsSwitch />);
}

describe("TurnAlertsSwitch on native", () => {
  it("shows nothing where alerts can't come", () => {
    renderNative({ type: "unavailable" });
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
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
