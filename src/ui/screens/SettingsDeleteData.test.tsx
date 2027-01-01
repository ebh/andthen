import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dataDeletion } from "../../client/services/dataDeletion";
import { drafts } from "../../client/services/drafts";
import { setSessionSource } from "../../client/services/sessionToken";
import { inFlight, jsonResponse } from "../../client/testing/testFixtures";
import { stubApi } from "../testing/apiStub";
import { clerk, resetClerk, setSignedIn, signInAs, signOut } from "../testing/clerkStub";
import { dismissTo, push, setFocused } from "../testing/routerStub";
import { renderPage, answerableQuestion, letEarlyPressesPass } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { Home } from "./Home";
import { Settings } from "./Settings";

/** The name is loaded with a request like the page's others. ChangeName.test.tsx has its states. */
vi.mock("../../client/hooks/useUserName", () => ({
  useUserName: () => ({ load: { type: "loaded", displayName: "Ana" }, reload: () => undefined }),
}));
vi.mock("@clerk/expo", async () => (await import("../testing/clerkStub")).clerkModule);
vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);

vi.setConfig({ testTimeout: 15_000 });

beforeEach(() => {
  resetClerk();
  signOut();
  dataDeletion.finish();
  dismissTo.mockClear();
  setViewport(390, 844);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Your data in Settings", () => {
  // Pins the whole of a deletion for someone with no account: asked first, safe to back out of,
  // said to have failed when it has, and finished by the retry, which leaves nothing typed behind.
  it("deletes the data of someone with no account, through a failure, then says so", async () => {
    const api = stubApi();
    api.queue("me", jsonResponse(200, HOLDS_DATA), jsonResponse(200, HOLDS_DATA));
    const first = inFlight();
    api.queue("delete", first.response);
    drafts.save("participant-1", { text: "Unsent.", startsParagraph: false, sentAfter: null });
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    const page = renderPage(<Settings />);
    const user = userEvent.setup();

    const action = await screen.findByRole("button", { name: "Delete my data" });
    await user.click(action);
    const asked = await question("Delete your data?");
    expect(
      asked.getByText(
        "This can’t be undone. You’ll leave every story, and your passages will disappear from them. Reports by you or about your passages may be kept. This covers this device only.",
      ),
    ).toBeInTheDocument();
    await user.click(asked.getByRole("button", { name: "Cancel" }));
    expect(api.sent("delete")).toHaveLength(0);

    await user.click(action);
    await user.click(
      (await question("Delete your data?")).getByRole("button", { name: "Delete my data" }),
    );
    expect(await screen.findByRole("button", { name: "Deleting…" })).toHaveAttribute(
      "aria-busy",
      "true",
    );

    first.finish(jsonResponse(500, { error: "internal_error" }));
    expect(await screen.findByText(UNFINISHED)).toHaveAttribute("role", "alert");
    expect(scrolled).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus();
    expect(drafts.read("participant-1").text).toBe("Unsent.");

    // Coming back to the page later must not take focus or scroll to the failure again. On the web
    // another route takes this one's place, so the page goes.
    page.unmount();
    scrolled.mockClear();
    const after = renderPage(<Settings />);
    expect(await screen.findByText(UNFINISHED)).toBeInTheDocument();
    expect(scrolled).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Settings" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { name: "Your data is deleted" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "You’ve left every story, and your passages are gone from them. Reports by you or about your passages may be kept.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "This covers this device only. If you used another phone or browser, delete your data there too. If you have an account, sign in to delete it.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Apple Account/)).not.toBeInTheDocument();
    expect(drafts.read("participant-1").text).toBe("");
    expect(api.sent("delete")).toHaveLength(2);
    expect(clerk.signOut).not.toHaveBeenCalled();

    // The way home opens it over this page, which is not to show itself again on the way.
    // Nor does it answer one press too many of the button that was there before it.
    const goHome = screen.getByRole("button", { name: "Go to the home page" });
    await user.click(goHome);
    expect(dismissTo).not.toHaveBeenCalled();
    letEarlyPressesPass();
    await user.click(goHome);
    expect(dismissTo).toHaveBeenCalledExactlyOnceWith("/");
    expect(screen.getByRole("heading", { name: "Your data is deleted" })).toBeInTheDocument();
    after.unmount();

    // It has been seen, so the next visit is to the settings, which have nothing left to offer.
    renderPage(<Settings />);
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Your data" })).not.toBeInTheDocument();
  });

  // Pins that someone who leaves while it runs is told how it ended where they are, once, and that the
  // settings then say the rest.
  it("says on the home page how a deletion ended for someone who left the settings", async () => {
    const api = stubApi();
    api.queue("me", jsonResponse(200, HOLDS_DATA), jsonResponse(200, HOLDS_DATA));
    const failing = inFlight();
    const failingAgain = inFlight();
    const finishing = inFlight();
    api.queue("delete", failing.response, failingAgain.response, finishing.response);
    const user = userEvent.setup();
    const first = renderPage(<Settings />);
    await user.click(await screen.findByRole("button", { name: "Delete my data" }));
    await user.click(
      (await question("Delete your data?")).getByRole("button", { name: "Delete my data" }),
    );
    first.unmount();
    const home = renderPage(<Home />);
    await screen.findByRole("link", { name: "Start a story" });
    expect(screen.queryByRole("link", { name: "Open Settings" })).not.toBeInTheDocument();

    failing.finish(jsonResponse(500, { error: "internal_error" }));
    const failed = await screen.findByText("Couldn’t finish deleting.");
    expect(failed.closest("[aria-live=polite]")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
    home.unmount();

    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    const second = renderPage(<Settings />);
    expect(screen.getByText(UNFINISHED)).toBeInTheDocument();
    expect(scrolled).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    second.unmount();

    // It ends on the visit after the one that started it, whose own group comes into view.
    const third = renderPage(<Settings />);
    scrolled.mockClear();
    failingAgain.finish(jsonResponse(500, { error: "internal_error" }));
    expect(await screen.findByText(UNFINISHED)).toBeInTheDocument();
    expect(scrolled.mock.contexts).toEqual([screen.getByRole("group", { name: "Your data" })]);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    third.unmount();
    const homeAgain = renderPage(<Home />);
    expect(screen.queryByText("Couldn’t finish deleting.")).not.toBeInTheDocument();
    finishing.finish(new Response(null, { status: 204 }));
    expect(await screen.findByText("Your data is deleted.")).toBeInTheDocument();
    homeAgain.unmount();

    const fourth = renderPage(<Settings />);
    expect(screen.getByRole("heading", { name: "Your data is deleted" })).toBeInTheDocument();
    fourth.unmount();
    renderPage(<Home />);
    expect(screen.queryByText("Your data is deleted.")).not.toBeInTheDocument();
  });

  // A failed deletion stays on the page, and the next person to use it must not retry it unasked.
  it("asks first when someone else signs in after a deletion failed", async () => {
    signInAs("user_ana");
    const api = stubApi();
    api.queue("delete", jsonResponse(500, { error: "internal_error" }));
    renderPage(<Settings />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Delete my account" }));
    await user.click(
      (await question("Delete your account?")).getByRole("button", { name: "Delete my account" }),
    );
    await screen.findByRole("button", { name: "Try again" });

    act(() => {
      signOut();
    });
    act(() => {
      signInAs("user_ben");
    });

    expect(screen.queryByText(UNFINISHED)).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Delete my account" }));
    await question("Delete your account?");
    expect(api.sent("delete")).toHaveLength(1);
  });

  // Pins that the last page outlives the sign-out that the deletion causes, and tells someone who
  // signed in with Apple what only they can do. The session of a deleted account must not outlast
  // it, even when Clerk can't be asked to end it.
  it("deletes an account, signs out and says how to remove the app from Apple", async () => {
    signInAs("user_ana");
    clerk.email = "ana@example.com";
    clerk.providers = ["apple"];
    vi.mocked(clerk.signOut).mockRejectedValue(new Error("offline"));
    const api = stubApi();
    renderPage(<Settings />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Delete my account" }));
    const asked = await question("Delete your account?");
    expect(
      asked.getByText(
        "This can’t be undone. You’ll leave every story, and your passages will disappear from them. Reports by you or about your passages may be kept.",
      ),
    ).toBeInTheDocument();
    await user.click(asked.getByRole("button", { name: "Delete my account" }));

    const done = await screen.findByRole("heading", { name: "Your account is deleted" });
    expect(done).toHaveFocus();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(clerk.signOut).toHaveBeenCalledOnce();
    expect(screen.queryByText(/This covers this device only/)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: APPLE_HEADING })).toBeInTheDocument();
    expect(
      screen.getByText(/^Your account here is already deleted\. Your Apple Account may/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Apple’s help page" })).toHaveAttribute(
      "href",
      "https://support.apple.com/en-us/102571",
    );
    expect(api.sent("delete")).toHaveLength(1);
  });

  // Pins that the page never goes quiet in the middle of a deletion, which signs the account out before
  // it is over, and that nobody can sign out by hand while the deletion needs the session.
  it("says it is deleting until it says it is done", async () => {
    signInAs("user_ana");
    const api = stubApi();
    const answer = inFlight();
    api.queue("delete", answer.response);
    const signedOut = Promise.withResolvers<undefined>();
    vi.mocked(clerk.signOut).mockImplementation(() => {
      signOut();

      return signedOut.promise;
    });
    renderPage(<Settings />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Delete my account" }));
    await user.click(
      (await question("Delete your account?")).getByRole("button", { name: "Delete my account" }),
    );
    expect(screen.getByRole("button", { name: "Sign out" })).toBeDisabled();
    await act(async () => {
      answer.finish(new Response(null, { status: 204 }));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(clerk.signOut).toHaveBeenCalled();
    });

    expect(screen.getByRole("button", { name: "Deleting…" })).toBeInTheDocument();

    await act(async () => {
      signedOut.resolve(undefined);
      await signedOut.promise;
    });
    expect(
      await screen.findByRole("heading", { name: "Your account is deleted" }),
    ).toBeInTheDocument();
  });

  // A session can end with the deletion unconfirmed. The account may or may not be there, so the
  // page says neither, and someone with an Apple sign-in may not get another chance at the steps.
  it("says they were signed out when the session ends on a failed deletion", async () => {
    signInAs("user_ana");
    clerk.email = "ana@example.com";
    clerk.providers = ["apple"];
    const api = stubApi();
    api.queue("delete", jsonResponse(500, { error: "internal_error" }));
    renderPage(<Settings />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Delete my account" }));
    await user.click(
      (await question("Delete your account?")).getByRole("button", { name: "Delete my account" }),
    );
    await screen.findByRole("button", { name: "Try again" });
    act(() => {
      signOut();
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You were signed out before the deletion was confirmed. Sign in to check. If your stories are still there, delete your account in Settings.",
    );
    // The way on comes before the steps, which say nothing is deleted here.
    expect(
      screen
        .getByRole("button", { name: "Sign in to check" })
        .compareDocumentPosition(screen.getByRole("heading", { name: APPLE_HEADING })),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByText(/^Your Apple Account may still list/)).toBeInTheDocument();
    expect(screen.queryByText(/already deleted/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Delete|Try)/ })).not.toBeInTheDocument();
    // The button is the one pressed before, so focus is still on it.
    expect(screen.getByRole("button", { name: "Sign in to check" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Sign in to check" }));
    expect(push).toHaveBeenCalledWith("/sign-in");
  });

  // Pins that someone who chose to sign out is not told that they were signed out.
  it("forgets a failed deletion when they sign out themselves", async () => {
    signInAs("user_ana");
    vi.mocked(clerk.removeSessions).mockImplementation(() => {
      signOut();

      return Promise.resolve();
    });
    const api = stubApi();
    // The device goes on holding something, however often it is asked.
    api.queue("me", ...Array.from({ length: 8 }, () => jsonResponse(200, HOLDS_DATA)));
    api.queue("delete", jsonResponse(500, { error: "internal_error" }));
    renderPage(<Settings />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Delete my account" }));
    await user.click(
      (await question("Delete your account?")).getByRole("button", { name: "Delete my account" }),
    );
    await screen.findByText(UNFINISHED);

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("button", { name: "Delete my data" })).toBeInTheDocument();
    expect(screen.queryByText(/signed out before/)).not.toBeInTheDocument();
  });

  // A session the server refuses is still there, and the sign-in page would take it for a finished
  // sign-in, so it has to be ended first.
  it("ends a refused session before going to sign in, and says when it can't", async () => {
    signInAs("user_ana");
    const api = stubApi();
    api.queue("delete", refused(), refused());
    vi.mocked(clerk.removeSessions)
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementation(() => {
        signOut();

        return Promise.resolve();
      });
    renderPage(<Settings />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Delete my account" }));
    await user.click(
      (await question("Delete your account?")).getByRole("button", { name: "Delete my account" }),
    );
    push.mockClear();
    await user.click(await screen.findByRole("button", { name: "Sign in to check" }));
    expect(
      await screen.findByText("Couldn’t reach the sign-in service. Try again."),
    ).toHaveAttribute("role", "alert");
    expect(push).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Sign in to check" }));
    await waitFor(() => {
      expect(push).toHaveBeenCalledWith("/sign-in");
    });
    expect(clerk.removeSessions).toHaveBeenCalledTimes(2);
  });

  it("does not take someone who has left the settings to sign in", async () => {
    signInAs("user_ana");
    stubApi().queue("delete", refused(), refused());
    const ending = Promise.withResolvers<undefined>();
    vi.mocked(clerk.removeSessions).mockReturnValueOnce(ending.promise);
    renderPage(<Settings />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Delete my account" }));
    await user.click(
      (await question("Delete your account?")).getByRole("button", { name: "Delete my account" }),
    );
    push.mockClear();
    await user.click(await screen.findByRole("button", { name: "Sign in to check" }));

    setFocused(false);
    signOut();
    await act(async () => {
      ending.resolve(undefined);
      await ending.promise;
    });
    setFocused(true);
    expect(push).not.toHaveBeenCalled();
  });

  // Signing in half-way through changes what deleting means, so it is asked again.
  it("asks about the account when someone signs in while their data is being deleted", async () => {
    const api = stubApi();
    api.queue("me", jsonResponse(200, HOLDS_DATA), jsonResponse(200, HOLDS_DATA));
    const answer = inFlight();
    api.queue("delete", answer.response);
    renderPage(<Settings />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Delete my data" }));
    await user.click(
      (await question("Delete your data?")).getByRole("button", { name: "Delete my data" }),
    );
    await act(async () => {
      signInAs("user_ana");
      answer.finish(jsonResponse(409, { error: "stale_turn" }));
      await answer.response;
    });

    const asked = await question("Delete your account?");
    expect(api.sent("delete")).toHaveLength(1);
    await user.click(asked.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  // A blocked or slow Clerk must not take the way to delete from someone with no account.
  it("offers to delete the device's data once the wait for sign-in runs out", async () => {
    setSessionSource(null);
    setSignedIn(undefined);
    const api = stubApi();
    api.queue("me", jsonResponse(200, HOLDS_DATA), jsonResponse(200, HOLDS_DATA));
    renderPage(<Settings />);

    const action = await screen.findByRole("button", { name: "Delete my data" }, { timeout: 6000 });
    await userEvent.setup().click(action);
    await question("Delete your data?");

    act(() => {
      signInAs("user_ana");
    });

    // The question named the device's data, so it is not one about the account.
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(await screen.findByRole("button", { name: "Delete my account" })).toBeInTheDocument();
  });
});

/** What the server says to a session it no longer takes. */
const refused = (): Response => jsonResponse(401, { error: "invalid_session_token" });
/** Settings asks twice: for this, and for the suggestions. */
const HOLDS_DATA = { displayName: "Ana", holdsData: true, suggestionConsent: false };
const APPLE_HEADING = "Remove And\u00A0then from your Apple Account";
const UNFINISHED = "Couldn’t finish deleting. Some of it may already be gone. Try again.";

/** The question the delete button asks, once it has opened. */
async function question(title: string) {
  return within(await answerableQuestion(title));
}
