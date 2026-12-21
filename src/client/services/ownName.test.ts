import { afterEach, describe, expect, it, vi } from "vitest";

import { jsonResponse } from "../testing/testFixtures";
import { createOwnName } from "./ownName";

const added = vi.hoisted((): { listener: (() => void) | null } => ({ listener: null }));

vi.mock("./account", () => ({
  onDeviceUserAdded: (listener: () => void) => {
    added.listener = listener;

    return () => {
      added.listener = null;
    };
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createOwnName", () => {
  // Joining an account can give the user the account's name. Without the refetch, a form would
  // keep asking for a name and the server would refuse the one it sends.
  it("refetches without going back to loading when a device user has been added, and stops when the form closes", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, { displayName: null }))
      .mockResolvedValueOnce(jsonResponse(200, { displayName: "Ana" }));
    vi.stubGlobal("fetch", fetchMock);
    const stopReturn = vi.fn<() => void>();
    const name = createOwnName(() => stopReturn);
    const close = name.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(name.getSnapshot()).toEqual({ type: "loaded", displayName: null });
    });

    added.listener?.();
    expect(name.getSnapshot()).toEqual({ type: "loaded", displayName: null });

    await vi.waitFor(() => {
      expect(name.getSnapshot()).toEqual({ type: "loaded", displayName: "Ana" });
    });
    close();
    expect(stopReturn).toHaveBeenCalledOnce();
    expect(added.listener).toBeNull();
  });
});
