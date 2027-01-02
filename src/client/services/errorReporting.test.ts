import { describe, expect, it, vi } from "vitest";

import {
  outgoingErrorReport,
  startErrorReporting,
  type RunningErrorReports,
} from "./errorReporting";

describe("outgoingErrorReport", () => {
  it("cleans an error report and says where it came from", () => {
    const event = {
      uuid: "1",
      event: "$exception",
      properties: { $os: "iOS", $current_url: "https://app.andthen.page/abc12" },
    };

    expect(outgoingErrorReport(event, "store-app")).toStrictEqual({
      uuid: "1",
      event: "$exception",
      properties: { $os: "iOS", source: "store-app", $geoip_disable: true },
    });
  });

  it("names the source of a report with no properties", () => {
    expect(outgoingErrorReport({ event: "$exception" }, "web")).toStrictEqual({
      event: "$exception",
      properties: { source: "web", $geoip_disable: true },
    });
  });

  it.each([{ event: "$pageview" }, { event: "$autocapture" }, null])("drops %o", (event) => {
    expect(outgoingErrorReport(event, "web")).toBeNull();
  });
});

const running: RunningErrorReports = { stop: () => undefined, resume: () => undefined };
const starter = () => vi.fn<(projectToken: string) => RunningErrorReports>(() => running);

describe("startErrorReporting", () => {
  it("starts with the build's project token", () => {
    const start = starter();

    expect(startErrorReporting("phc_test", start)).toBe(running);
    expect(start).toHaveBeenCalledExactlyOnceWith("phc_test");
  });

  it("lets the app load when the reports can't start", () => {
    const logged = vi.spyOn(console, "error").mockReturnValue();
    const failure = new Error("no storage");

    expect(
      startErrorReporting("phc_test", () => {
        throw failure;
      }),
    ).toBeNull();
    expect(logged).toHaveBeenCalledExactlyOnceWith("Error reports not started", failure);
  });

  it.each([undefined, ""])("does not start when the token is %o", (projectToken) => {
    const start = starter();

    expect(startErrorReporting(projectToken, start)).toBeNull();
    expect(start).not.toHaveBeenCalled();
  });
});
