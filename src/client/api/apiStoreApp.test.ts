import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchMe } from "./api";
import { jsonResponse } from "../testing/testFixtures";

// A file of its own because vi.mock("../platform/storeAppConnection") applies to the whole file. It stands in for
// storeAppConnection.native.ts, which Node cannot load. Pins that api.ts sends a store app's requests to
// the Worker's origin with its device token, and returns a failure when the token can't be had.
const deviceToken = vi.hoisted(() => vi.fn<() => Promise<string>>());
vi.mock("../platform/storeAppConnection", () => ({
  storeAppConnection: { origin: "https://app.andthen.page", deviceToken },
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch() {
  const fetchMock = vi.fn<typeof fetch>(() =>
    Promise.resolve(jsonResponse(200, { displayName: null })),
  );
  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
}

describe("api requests from a store app", () => {
  it("go to the Worker's origin", async () => {
    deviceToken.mockResolvedValue("ab".repeat(32));
    const fetchMock = stubFetch();

    await fetchMe();

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://app.andthen.page/api/users/me");
  });

  it("carry the device token", async () => {
    deviceToken.mockResolvedValue("ab".repeat(32));
    const fetchMock = stubFetch();

    await fetchMe();

    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
      "X-Device-Token": "ab".repeat(32),
    });
  });

  it("fail as a network failure, sending nothing, when the device token can't be had", async () => {
    deviceToken.mockRejectedValue(new Error("keychain locked"));
    const fetchMock = stubFetch();

    expect(await fetchMe()).toEqual({ ok: false, failure: { type: "network" } });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
