import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { drafts } from "../../client/services/drafts";
import { SignInStatus } from "./SignInStatus";
import { clerk, resetClerk, setSignedIn } from "../testing/clerkStub";
import { inTheme, renderPage } from "../testing/testRender";

const alerts = vi.hoisted(() => ({ turnOff: vi.fn<() => Promise<boolean>>() }));

vi.mock("@clerk/expo", async () => (await import("../testing/clerkStub")).clerkModule);
vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/turnAlerts", () => ({
  useTurnAlerts: () => ({
    state: { type: "unavailable" },
    turnOn: vi.fn<() => void>(),
    turnOff: alerts.turnOff,
  }),
}));

beforeEach(() => {
  resetClerk();
  alerts.turnOff.mockReset().mockResolvedValue(true);
});

// Home's tests reach the signed-out link and a successful sign-out through the page. What
// only Clerk's own state decides is covered here.
describe("SignInStatus", () => {
  // Pins that nothing shows while Clerk is still loading, since until then the component cannot
  // tell a signed-out visitor from a signed-in one. Without it a signed-in writer would first be
  // offered a sign-in link.
  it("shows nothing until Clerk has loaded, then offers sign-in to someone signed out", () => {
    setSignedIn(undefined);
    const onSignedOut = vi.fn<() => void>();
    const { rerender } = renderPage(<SignInStatus hasStories onSignedOut={onSignedOut} />);

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();

    act(() => {
      setSignedIn(false);
    });

    expect(screen.getByText("Use your stories on all your devices")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();

    rerender(inTheme(<SignInStatus hasStories={false} onSignedOut={onSignedOut} />));
    expect(screen.getByText("Already have stories?")).toBeInTheDocument();
  });

  // Pins the order that keeps a browser from being left subscribed: alerts go off while the
  // session can still authorise the Worker, then Clerk signs out, then the page is told. It also
  // pins that a failed sign-out leaves the writer signed in with a message, that trying again clears
  // the message, that their drafts leave the device only once they are signed out, and that Clerk
  // does not open another page.
  it("turns alerts off, then signs out, then tells the page, and recovers from a failed sign-out", async () => {
    setSignedIn(true);
    clerk.userId = "user_1";
    const order: string[] = [];
    const alertsOff = Promise.withResolvers<boolean>();
    const secondSignOut = Promise.withResolvers<undefined>();
    alerts.turnOff
      .mockImplementationOnce(() => {
        order.push("alerts off");

        return alertsOff.promise;
      })
      .mockImplementation(() => {
        order.push("alerts off");

        return Promise.resolve(true);
      });
    vi.mocked(clerk.signOut)
      .mockImplementationOnce(() => {
        order.push("sign out");

        return Promise.reject(new Error("offline"));
      })
      .mockImplementation(() => {
        order.push("sign out");

        return secondSignOut.promise;
      });
    const onSignedOut = vi.fn<() => void>(() => {
      order.push("page told");
    });
    const { rerender } = renderPage(<SignInStatus hasStories onSignedOut={onSignedOut} />);
    const user = userEvent.setup();

    // Signed in with no email known yet, then with one.
    expect(screen.getByText("Signed in")).toBeInTheDocument();
    clerk.email = "ana@example.com";
    rerender(inTheme(<SignInStatus hasStories onSignedOut={onSignedOut} />));
    expect(screen.getByText("ana@example.com")).toBeInTheDocument();
    expect(screen.queryByText("Signed in")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
    expect(screen.getByRole("alert")).toHaveTextContent(/^$/);

    drafts.save("aaaaa", { text: "Unsent", startsParagraph: false, sentAfter: null });

    // Waiting on the alerts: the button is held and Clerk is not asked yet.
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(screen.getByRole("button", { name: "Signing out…" })).toBeDisabled();
    expect(clerk.signOut).not.toHaveBeenCalled();

    // Clerk fails: the writer stays signed in, is told, and the page hears nothing.
    alertsOff.resolve(true);
    expect(await screen.findByText("Couldn’t sign out. Try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
    expect(onSignedOut).not.toHaveBeenCalled();
    expect(drafts.read("aaaaa").text).toBe("Unsent");

    // Tried again: the message goes while the request is out, and the page is told only after it.
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("button", { name: "Signing out…" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(/^$/);
    expect(onSignedOut).not.toHaveBeenCalled();
    secondSignOut.resolve(undefined);
    await waitFor(() => {
      expect(onSignedOut).toHaveBeenCalledOnce();
    });
    expect(drafts.read("aaaaa").text).toBe("");
    expect(order).toEqual(["alerts off", "sign out", "alerts off", "sign out", "page told"]);
    expect(clerk.signOut).toHaveBeenLastCalledWith(expect.any(Function));
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  });

  // Pins that a phone whose alerts could not be switched off stays signed in: signing out first
  // would leave the Worker pushing the account's turns to a signed-out phone.
  it("stays signed in, and says so, when alerts could not be turned off", async () => {
    setSignedIn(true);
    clerk.userId = "user_1";
    alerts.turnOff.mockResolvedValue(false);
    const onSignedOut = vi.fn<() => void>();
    renderPage(<SignInStatus hasStories onSignedOut={onSignedOut} />);

    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));

    expect(await screen.findByText("Couldn’t sign out. Try again.")).toBeInTheDocument();
    expect(clerk.signOut).not.toHaveBeenCalled();
    expect(onSignedOut).not.toHaveBeenCalled();
  });
});
