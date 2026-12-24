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

  // Pins that ending a session leaves the page where it is: given no callback, Clerk opens the home
  // page, over the sign-in page a signed-out reader has just asked for.
  it("ends the session without letting Clerk open another page", async () => {
    const { result } = renderHook(() => useAccountSession(), { wrapper: AccountSessionProvider });

    await result.current.end();

    expect(clerk.signOut).toHaveBeenCalledExactlyOnceWith(expect.any(Function));
  });

  it("refuses to guess outside the provider", () => {
    expect(() => renderHook(() => useAccountSession())).toThrow("AccountSessionProvider");
  });
});
