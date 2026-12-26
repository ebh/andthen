import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { drafts } from "../../client/services/drafts";
import { setSessionSource } from "../../client/services/sessionToken";
import { stubApi } from "../testing/apiStub";
import { clerk, resetClerk, setSignedIn, signInAs, signOut } from "../testing/clerkStub";
import { renderPage } from "../testing/testRender";
import { Settings } from "./Settings";

const alerts = vi.hoisted(() => ({ turnOff: vi.fn<() => Promise<boolean>>() }));

vi.mock("@clerk/expo", async () => (await import("../testing/clerkStub")).clerkModule);
vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/turnAlerts", () => ({
  useTurnAlerts: () => ({ forget: () => Promise.resolve() }),
  browserTurnAlerts: () => ({
    getSnapshot: () => ({ type: "unavailable" }),
    turnOn: () => Promise.resolve(),
    turnOff: alerts.turnOff,
  }),
}));

vi.setConfig({ testTimeout: 15_000 });

const FAILED = "Couldn’t sign out. Try again.";
/** The page keeps room for what it may come to show with hidden copies of it. */
const SEEN = { ignore: "[aria-hidden] *" };

const account = () => within(screen.getByRole("group", { name: "Account" }));

beforeEach(() => {
  resetClerk();
  signOut();
  stubApi();
  alerts.turnOff.mockReset().mockResolvedValue(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Account in Settings", () => {
  // Pins the order that keeps a browser from being left subscribed: alerts go off while the session
  // can still authorise the Worker, and only then does Clerk sign out. It also pins that a failure
  // leaves the writer signed in with a message, that their drafts leave the device only once they are
  // signed out, and that focus, whose button has gone, goes to what is said in its place.
  it("signs out, through a failure, and says so where the button was", async () => {
    signInAs("user_ana");
    const order: string[] = [];
    alerts.turnOff.mockImplementation(() => {
      order.push("alerts off");

      return Promise.resolve(true);
    });
    const failing = Promise.withResolvers<undefined>();
    vi.mocked(clerk.removeSessions)
      .mockImplementationOnce(() => {
        order.push("sign out");

        return failing.promise;
      })
      .mockImplementation(() => {
        order.push("sign out");
        clerk.email = null;
        signOut();

        return Promise.resolve();
      });
    renderPage(<Settings />);
    const user = userEvent.setup();
    // Signed in with no email known yet, then with one.
    expect(account().getByText("Signed in", SEEN)).toBeInTheDocument();
    act(() => {
      clerk.email = "ana@example.com";
      setSignedIn(false);
      setSignedIn(true);
    });
    // Nobody is told of it as news.
    expect(account().getByText("ana@example.com")).not.toHaveAttribute("role");
    expect(account().queryByRole("link")).not.toBeInTheDocument();
    drafts.save("aaaaa", { text: "Unsent", startsParagraph: false, sentAfter: null });

    await user.click(account().getByRole("button", { name: "Sign out" }));
    const busy = await account().findByRole("button", { name: "Signing out…" });
    expect(busy).toHaveAttribute("aria-busy", "true");
    await user.click(busy);
    failing.reject(new Error("offline"));
    expect(await account().findByRole("alert")).toHaveTextContent(FAILED);
    expect(account().getByText("ana@example.com")).toBeInTheDocument();
    expect(account().getByRole("button", { name: "Sign out" })).toHaveFocus();
    expect(drafts.read("aaaaa").text).toBe("Unsent");

    await user.keyboard("{Enter}");
    const said = await account().findByRole("status");
    expect(said).toHaveTextContent(
      "You’re signed out. An account keeps your stories on all your devices.",
    );
    await waitFor(() => {
      expect(said).toHaveFocus();
    });
    expect(order).toEqual(["alerts off", "sign out", "alerts off", "sign out"]);
    expect(drafts.read("aaaaa").text).toBe("");
    expect(account().queryByRole("alert")).not.toBeInTheDocument();
    const signIn = account().getByRole("link", { name: "Sign in" });
    expect(signIn).toHaveAttribute("href", "/sign-in?from=settings");
    // Above the words, as a second press of "Sign out" would open it if it were in that place.
    expect(signIn.compareDocumentPosition(said)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    // Someone signs in and their session ends by itself: they did not sign out.
    act(() => {
      signInAs("user_ben");
    });
    act(() => {
      signOut();
    });
    expect(account().queryByRole("status")).not.toBeInTheDocument();
    expect(account().getByText(/^An account keeps your stories/, SEEN)).toBeInTheDocument();
  });

  // Pins that a phone whose alerts could not be switched off stays signed in: signing out first
  // would leave the Worker pushing the account's turns to a signed-out phone.
  it("stays signed in, and says so, when alerts could not be turned off", async () => {
    signInAs("user_ana");
    alerts.turnOff.mockResolvedValue(false);
    renderPage(<Settings />);

    await userEvent.setup().click(account().getByRole("button", { name: "Sign out" }));

    expect(await account().findByRole("alert")).toHaveTextContent(FAILED);
    expect(clerk.removeSessions).not.toHaveBeenCalled();
  });

  // Pins that whoever comes back while it runs is told that it worked, as whoever stayed is.
  it("says that they are signed out to someone who came back while it ran", async () => {
    signInAs("user_ana");
    const ending = Promise.withResolvers<undefined>();
    vi.mocked(clerk.removeSessions).mockImplementationOnce(async () => {
      await ending.promise;
      signOut();
    });
    const first = renderPage(<Settings />);
    await userEvent.setup().click(account().getByRole("button", { name: "Sign out" }));
    first.unmount();
    renderPage(<Settings />);

    await act(async () => {
      ending.resolve(undefined);
      await ending.promise;
    });

    expect(await account().findByRole("status")).toHaveTextContent("You’re signed out.");
  });

  // Until Clerk has loaded, the page can't tell the two apart, and a signed-in writer must not be
  // offered a sign-in. A browser that blocks Clerk must not wait for good.
  it("offers a sign-in only once Clerk has loaded, or the wait for it has run out", async () => {
    setSessionSource(null);
    setSignedIn(undefined);
    renderPage(<Settings />);

    expect(account().getByRole("status")).toHaveTextContent("Loading…");
    expect(account().queryByRole("link")).not.toBeInTheDocument();

    expect(
      await account().findByRole("link", { name: "Sign in" }, { timeout: 6000 }),
    ).toBeVisible();
    expect(account().queryByRole("status")).not.toBeInTheDocument();
  });
});
