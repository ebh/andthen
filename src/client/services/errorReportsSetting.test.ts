import { describe, expect, it, vi } from "vitest";

import type { DeviceStorage } from "./drafts";
import { createErrorReportsSetting } from "./errorReportsSetting";

const nothingListens = () => undefined;

/** A device that holds `initial`, and a way to change it as another tab would. */
function setUp(initial: string | null = null, keeps = true) {
  let held = initial;
  let heard: () => void = nothingListens;
  const storage: DeviceStorage = {
    read: () => held,
    write(_key, value) {
      held = keeps ? value : held;
    },
    onChangedElsewhere(_key, listener) {
      heard = listener;

      return nothingListens;
    },
  };
  const reports = { stop: vi.fn<() => void>(), resume: vi.fn<() => void>() };
  const startReports = vi.fn<() => typeof reports | null>(() => reports);

  return {
    setting: createErrorReportsSetting({ storage, startReports }),
    reports,
    startReports,
    held: () => held,
    changeElsewhere: (value: string | null) => {
      held = value;
      heard();
    },
  };
}

describe("createErrorReportsSetting", () => {
  it("sends reports until someone turns them off, and keeps that choice", () => {
    const { setting, reports, startReports, held } = setUp();
    setting.start();

    expect(startReports).toHaveBeenCalledOnce();
    expect(setting.getSnapshot()).toEqual({ isOn: true, isKept: true });

    setting.choose(false);
    expect(reports.stop).toHaveBeenCalledOnce();
    expect(setting.getSnapshot()).toEqual({ isOn: false, isKept: true });
    expect(held()).toBe("off");

    setting.choose(true);
    expect(reports.resume).toHaveBeenCalledOnce();
    expect(startReports).toHaveBeenCalledOnce();
    expect(setting.getSnapshot()).toEqual({ isOn: true, isKept: true });
    expect(held()).toBe("on");
  });

  // Starting the iOS client already sends a request, and a crash that was waiting.
  it("never starts reports that are off, until someone turns them on", () => {
    const { setting, startReports } = setUp("off");
    setting.start();

    expect(startReports).not.toHaveBeenCalled();
    expect(setting.getSnapshot().isOn).toBe(false);

    setting.choose(false);
    expect(startReports).not.toHaveBeenCalled();

    setting.choose(true);
    expect(startReports).toHaveBeenCalledOnce();
  });

  it("follows a choice made in another tab, and one that was cleared", () => {
    const { setting, reports, changeElsewhere } = setUp();
    setting.start();

    changeElsewhere("off");
    expect(reports.stop).toHaveBeenCalledOnce();
    expect(setting.getSnapshot().isOn).toBe(false);

    changeElsewhere(null);
    expect(reports.resume).toHaveBeenCalledOnce();
    expect(setting.getSnapshot().isOn).toBe(true);
  });

  // Pins that there is never a second client running that turning reports off doesn't reach. The
  // storage tells of a change when it only might have missed one.
  it("starts nothing when it hears of a choice it already has", () => {
    const { setting, reports, startReports, changeElsewhere } = setUp();
    setting.start();
    changeElsewhere("on");
    setting.choose(true);

    expect(startReports).toHaveBeenCalledOnce();
    expect(reports.resume).not.toHaveBeenCalled();
  });

  it("turns reports off for now when the browser keeps nothing, and says that it was not kept", () => {
    const { setting, reports } = setUp(null, false);
    setting.start();
    setting.choose(false);

    expect(reports.stop).toHaveBeenCalledOnce();
    expect(setting.getSnapshot()).toEqual({ isOn: false, isKept: false });
  });

  it("takes a choice in a build that reports nothing", () => {
    const { setting, startReports } = setUp();
    startReports.mockReturnValue(null);
    setting.start();
    setting.choose(false);

    expect(setting.getSnapshot().isOn).toBe(false);
  });
});
