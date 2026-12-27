import { describe, expect, it } from "vitest";

import { themeNameFor } from "./themeName";

describe("themeNameFor", () => {
  it("is dark only when the device asks for dark, if the app follows the system", () => {
    expect(themeNameFor("system", "dark")).toBe("dark");
    expect(themeNameFor("system", "light")).toBe("light");
    expect(themeNameFor("system", null)).toBe("light");
  });

  it("is what the person chose, whatever the device asks for", () => {
    expect(themeNameFor("light", "dark")).toBe("light");
    expect(themeNameFor("dark", "light")).toBe("dark");
  });
});
