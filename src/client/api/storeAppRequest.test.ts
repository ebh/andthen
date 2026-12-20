import { describe, expect, it } from "vitest";

import type { StoreAppConnection } from "../services/deviceTokenSource";
import { apiUrl, livePage, storeAppHeaders } from "./storeAppRequest";

const connection: StoreAppConnection = {
  origin: "https://app.andthen.page",
  deviceToken: () => Promise.resolve("ab".repeat(32)),
};

describe("apiUrl", () => {
  it("keeps the path relative on the web", () => {
    expect(apiUrl("/api/stories", null)).toBe("/api/stories");
  });

  it("puts the Worker's origin before the path in a store app", () => {
    expect(apiUrl("/api/stories?cursor=x", connection)).toBe(
      "https://app.andthen.page/api/stories?cursor=x",
    );
  });
});

describe("storeAppHeaders", () => {
  it("sends nothing on the web", async () => {
    expect(await storeAppHeaders(null)).toEqual({});
  });

  it("sends the device token in a store app", async () => {
    expect(await storeAppHeaders(connection)).toEqual({ "X-Device-Token": "ab".repeat(32) });
  });
});

describe("livePage", () => {
  const browser = { protocol: "http:", host: "localhost:5173" };

  it("is the browser's own location on the web", () => {
    expect(livePage(null, browser)).toBe(browser);
  });

  it("is the Worker's origin in a store app", () => {
    const page = livePage({ ...connection, origin: "https://app.andthen.page:8443" }, browser);

    expect({ protocol: page.protocol, host: page.host }).toEqual({
      protocol: "https:",
      host: "app.andthen.page:8443",
    });
  });
});
