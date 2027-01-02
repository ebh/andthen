import { act, render, renderHook, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { clerk, resetClerk, setSignedIn } from "../../ui/testing/clerkStub";
import { addDeviceUserToAccount } from "../services/account";
import { getSessionToken, setSessionSource } from "../services/sessionToken";
import { startTurnAlerts } from "../services/turnAlerts";
import { AccountSessionProvider } from "./AccountSessionProvider";
import { useAccountSession } from "./useAccountSession";

vi.mock("@clerk/expo", async () => (await import("../../ui/testing/clerkStub")).clerkModule);
vi.mock("../services/account", () => ({
  onDeviceUserAdded: () => () => undefined,
  addDeviceUserToAccount: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));
vi.mock("../services/turnAlerts", () => ({
  startTurnAlerts: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

beforeEach(() => {
  resetClerk();
  setSessionSource(null);
});

function SignedIn() {
  return <p>{String(useAccountSession().isSignedIn)}</p>;
}

describe("AccountSessionProvider", () => {
  // Pins the wiring to Clerk: pages see who is signed in, the API client gets the token, and the
  // merge and the push refresh run. What each does is tested in accountSession.test.ts.
  it("follows Clerk for the pages, the API client, the merge and turn alerts", async () => {
    setSignedIn(undefined);
    vi.mocked(clerk.getToken).mockResolvedValue("tok-1");
    render(
      <AccountSessionProvider>
        <SignedIn />
      </AccountSessionProvider>,
    );

    expect(screen.getByText("undefined")).toBeInTheDocument();
    expect(startTurnAlerts).toHaveBeenCalledOnce();
    expect(addDeviceUserToAccount).not.toHaveBeenCalled();

    act(() => {
      setSignedIn(true);
    });

    expect(screen.getByText("true")).toBeInTheDocument();
    expect(addDeviceUserToAccount).toHaveBeenCalledOnce();
    expect(await getSessionToken()).toBe("tok-1");
  });

  // Pins that a device with no connection stays signed in, and that Clerk's own `signOut` is not
  // what ends a session: it signs out here alone, and the session is back at the next load. What
  // else can go wrong is tested in endSession.test.ts.
  it("ends the session once there is a connection, and not before", async () => {
    setSignedIn(true);
    vi.mocked(clerk.removeSessions).mockImplementation(() => {
      setSignedIn(false);

      return Promise.resolve();
    });
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const beforehand = vi.fn<() => Promise<void>>(() => Promise.resolve());
    const { result } = renderHook(() => useAccountSession(), { wrapper: AccountSessionProvider });

    await expect(result.current.end(beforehand)).rejects.toThrow("no connection");
    expect(result.current.isSignedIn).toBe(true);
    expect(beforehand).not.toHaveBeenCalled();

    online.mockReturnValue(true);
    await act(() => result.current.end(beforehand));

    expect(result.current.isSignedIn).toBe(false);
    expect(beforehand).toHaveBeenCalledOnce();
    expect(clerk.signOut).not.toHaveBeenCalled();
    online.mockRestore();
  });

  it("refuses to guess outside the provider", () => {
    expect(() => renderHook(() => useAccountSession())).toThrow("AccountSessionProvider");
  });
});
