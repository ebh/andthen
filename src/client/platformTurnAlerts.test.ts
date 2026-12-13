import { describe, expect, it } from "vitest";

import { appTurnAlerts } from "./platformTurnAlerts";

describe("appTurnAlerts in a browser", () => {
  it("has no app alerts, so the browser's are used", () => {
    expect(appTurnAlerts()).toBeUndefined();
  });
});
