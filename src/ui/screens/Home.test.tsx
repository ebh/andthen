import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { jsonResponse } from "../../client/testing/testFixtures";
import type { StorySummary } from "../../shared/api";
import { clerk, resetClerk, setSignedIn } from "../testing/clerkStub";
import { dataDeletion } from "../../client/services/dataDeletion";
import { drafts } from "../../client/services/drafts";
import { dropKeptValues } from "../../client/services/keptValue";
import { keptStories } from "../../client/services/myStories";
import { setSessionSource } from "../../client/services/sessionToken";
import { storyStart } from "../../client/services/storyStart";
import { Home } from "./Home";
import { Settings } from "./Settings";
import { push, refocus } from "../testing/routerStub";
import { hiddenLabels } from "../../client/platform/platformHiddenLabels";
import { fakeBlocks, inTheme, renderPage, scrollingElement } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("@clerk/expo", async () => (await import("../testing/clerkStub")).clerkModule);

vi.setConfig({ testTimeout: 15_000 });

const HOUR_MS = 60 * 60 * 1000;
const PITCH = /write it together/i;

beforeEach(() => {
  resetClerk();
  dropKeptValues();
  dataDeletion.finish();
  setViewport(390, 844);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Home", () => {
  // Pins the first visit: what the app is for and the way to start, and nothing of either until the
  // browser has answered, as someone with stories would see a page that is not theirs.
  it("shows someone new what the app is for, and where to start", async () => {
    const api = stubApi();
    const stories = inFlight();
    api.queue("stories", stories.response);
    renderPage(<Home />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("And then…");
    expect(screen.queryByRole("heading", { name: PITCH })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Start a story" })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("status", { name: "Loading your stories" })).getByRole(
        "progressbar",
        { name: "Loading your stories" },
      ),
    ).toBeInTheDocument();

    stories.finish(jsonResponse(200, { stories: [], nextCursor: null }));
    expect(await screen.findByRole("heading", { name: PITCH })).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Your stories" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start a story" })).toHaveAttribute(
      "href",
      "/new-story",
    );
    expect(
      within(screen.getByRole("list", { name: "How it works" }))
        .getAllByRole("listitem")
        .map((step) => step.textContent),
    ).toEqual([
      "1Start with an opening passage",
      "2Invite friends with a link",
      "3Take turns, up to 280 characters each",
    ]);
    expect(screen.getByText("Already have stories?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
    expect(screen.getByRole("link", { name: "support@andthen.page" })).toHaveAttribute(
      "href",
      "mailto:support@andthen.page",
    );
    // Nothing is held of a first visitor, so there is nothing to offer to delete.
    expect(screen.queryByRole("button", { name: /^Delete/ })).not.toBeInTheDocument();
  });

  // Pins that Settings, which holds the policies, can be reached by anyone in any state of the page, by
  // one link that stays the same element as the stories load, so that it keeps focus.
  it.each([
    ["phone", 390, 844],
    ["tablet", 820, 1180],
    ["desk", 1280, 800],
  ])("offers Settings on a %s while stories load, with none and with some", async (_on, w, h) => {
    setViewport(w, h);
    const api = stubApi();
    const stories = inFlight();
    api.queue("stories", stories.response);
    const first = renderPage(<Home />);
    const link = screen.getByRole("link", { name: "Settings" });
    expect(link).toHaveAttribute("href", "/settings");
    act(() => {
      link.focus();
    });

    stories.finish(jsonResponse(200, { stories: [], nextCursor: null }));
    await screen.findByRole("heading", { name: PITCH });
    expect(screen.getByRole("link", { name: "Settings" })).toHaveFocus();
    first.unmount();

    dropKeptValues();
    const listed = inFlight();
    api.queue("stories", listed.response);
    const second = renderPage(<Home />);
    act(() => {
      screen.getByRole("link", { name: "Settings" }).focus();
    });
    listed.finish(jsonResponse(200, { stories: [summary({})], nextCursor: null }));
    await screen.findByRole("region", { name: "Your stories" });
    expect(screen.getByRole("link", { name: "Settings" })).toHaveFocus();
    second.unmount();

    dropKeptValues();
    api.queue("stories", jsonResponse(500, { error: "internal_error" }));
    renderPage(<Home />);
    await screen.findByRole("alert");
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
  });

  it("puts focus back on Settings after a visit to it, and only then", () => {
    stubApi();
    const before = renderPage(<Home />);
    expect(document.body).toHaveFocus();
    before.unmount();

    renderPage(<Settings />).unmount();
    const after = renderPage(<Home />);
    expect(screen.getByRole("link", { name: "Settings" })).toHaveFocus();
    after.unmount();

    renderPage(<Home />);
    expect(document.body).toHaveFocus();
  });

  // Pins the whole of a deletion for someone with no account: asked first, safe to back out of,
  // said to have failed when it has, and finished by the retry, which leaves nothing typed behind.
  it("deletes the data of someone with no account, through a failure, then says so", async () => {
    const api = stubApi();
    api.queue("me", jsonResponse(200, HOLDS_DATA));
    const first = inFlight();
    api.queue("delete", first.response);
    drafts.save("participant-1", { text: "Unsent.", startsParagraph: false, sentAfter: null });
    const page = renderPage(<Home />);
    const user = userEvent.setup();

    const action = await screen.findByRole("button", { name: "Delete my data" });
    // Last on the page: after the way to write to us.
    expect(
      screen.getByRole("link", { name: "support@andthen.page" }).compareDocumentPosition(action),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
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
    expect(drafts.read("participant-1").text).toBe("Unsent.");

    // Coming back to the page later must not take focus or scroll to the failure again. On the web
    // another route takes this one's place, so the page goes.
    page.unmount();
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    renderPage(<Home />);
    expect(await screen.findByText(UNFINISHED)).toBeInTheDocument();
    expect(scrolled).not.toHaveBeenCalled();
    expect(document.body).toHaveFocus();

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

    await user.click(screen.getByRole("button", { name: "Go to the home page" }));
    expect(await screen.findByRole("heading", { name: PITCH })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Delete/ })).not.toBeInTheDocument();
  });

  // A failed deletion stays on the page, and the next person to use it must not retry it unasked.
  it("asks first when someone else signs in after a deletion failed", async () => {
    signInAs("user_ana");
    const api = stubApi();
    api.queue("delete", jsonResponse(500, { error: "internal_error" }));
    renderPage(<Home />);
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

  // Pins that signing out on purpose takes the failure with it, so the next person on the device
  // is not told to sign in and check someone else's account.
  it("forgets a failed deletion when they sign out themselves", async () => {
    signInAs("user_ana");
    clerk.email = "ana@example.com";
    vi.mocked(clerk.signOut).mockImplementation(() => {
      signOut();
      clerk.email = null;

      return Promise.resolve();
    });
    const api = stubApi();
    // The device goes on holding something, however often it is asked.
    api.queue("me", ...Array.from({ length: 8 }, () => jsonResponse(200, HOLDS_DATA)));
    api.queue("delete", jsonResponse(500, { error: "internal_error" }));
    renderPage(<Home />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Delete my account" }));
    await user.click(
      (await question("Delete your account?")).getByRole("button", { name: "Delete my account" }),
    );
    await screen.findByRole("button", { name: "Try again" });
    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("button", { name: "Delete my data" })).toBeInTheDocument();
    expect(screen.queryByText(/signed out before/)).not.toBeInTheDocument();
  });

  // Pins that the last page outlives the sign-out that the deletion causes, and tells someone who
  // signed in with Apple what only they can do. A wide screen's empty page offers it too.
  it("deletes an account, signs out and says how to remove the app from Apple", async () => {
    setViewport(1440, 900);
    signInAs("user_ana");
    clerk.email = "ana@example.com";
    clerk.providers = ["apple"];
    vi.mocked(clerk.signOut).mockImplementation(() => {
      signOut();
      clerk.email = null;

      return Promise.reject(new Error("The user no longer exists"));
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const api = stubApi();
    renderPage(<Home />);
    const user = userEvent.setup();

    await screen.findByRole("heading", { name: PITCH });
    await user.click(screen.getByRole("button", { name: "Delete my account" }));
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

  // Pins that the page never goes quiet in the middle of a deletion: the sign-out it causes reloads
  // the stories, and a phone shows nothing under the spinner of a list that is loading.
  it("says it is deleting until it says it is done, with signing out held", async () => {
    signInAs("user_ana");
    const api = stubApi();
    const answer = inFlight();
    api.queue("delete", answer.response);
    const signedOut = Promise.withResolvers<undefined>();
    vi.mocked(clerk.signOut).mockImplementation(() => {
      signOut();

      return signedOut.promise;
    });
    renderPage(<Home />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Delete my account" }));
    await user.click(
      (await question("Delete your account?")).getByRole("button", { name: "Delete my account" }),
    );
    expect(screen.getByRole("button", { name: "Sign out" })).toBeDisabled();
    api.queue("stories", inFlight().response, inFlight().response, inFlight().response);
    await act(async () => {
      answer.finish(new Response(null, { status: 204 }));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(clerk.signOut).toHaveBeenCalled();
    });

    expect(screen.getByRole("status", { name: "Loading your stories" })).toBeInTheDocument();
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
    renderPage(<Home />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Delete my account" }));
    await user.click(
      (await question("Delete your account?")).getByRole("button", { name: "Delete my account" }),
    );
    await screen.findByRole("button", { name: "Try again" });
    act(() => {
      signOut();
    });

    expect(await screen.findByText(/^You were signed out before/)).toHaveAttribute("role", "alert");
    // The way on comes before the steps, which say nothing is deleted here.
    expect(
      screen
        .getByRole("button", { name: "Sign in to check" })
        .compareDocumentPosition(screen.getByRole("heading", { name: APPLE_HEADING })),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByText(/^Your Apple Account may still list/)).toBeInTheDocument();
    expect(screen.queryByText(/already deleted/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Delete|Try)/ })).not.toBeInTheDocument();
    // The page is rebuilt as the session ends, which leaves focus nowhere and the message unseen.
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign in to check" })).toHaveFocus();
    });
    await user.click(screen.getByRole("button", { name: "Sign in to check" }));
    expect(push).toHaveBeenCalledWith("/sign-in");
  });

  // A session the server refuses is still there, and the sign-in page would take it for a finished
  // sign-in, so it has to be ended first.
  it("ends a refused session before going to sign in, and says when it can't", async () => {
    signInAs("user_ana");
    const api = stubApi();
    api.queue("delete", refused(), refused());
    vi.mocked(clerk.signOut)
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementation(() => {
        signOut();

        return Promise.resolve();
      });
    renderPage(<Home />);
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
    expect(clerk.signOut).toHaveBeenCalledTimes(2);
  });

  // Signing in half-way through changes what deleting means, so it is asked again.
  it("asks about the account when someone signs in while their data is being deleted", async () => {
    const api = stubApi();
    api.queue("me", jsonResponse(200, HOLDS_DATA));
    const answer = inFlight();
    api.queue("delete", answer.response);
    renderPage(<Home />);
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
    // A desk with stories listed, where the rail stays through a change of sign-in.
    setViewport(1440, 900);
    setSessionSource(null);
    setSignedIn(undefined);
    const api = stubApi();
    api.queue("me", jsonResponse(200, HOLDS_DATA), jsonResponse(200, HOLDS_DATA));
    const listed = { stories: [summary({})], nextCursor: null };
    api.queue("stories", jsonResponse(200, listed), jsonResponse(200, listed));
    renderPage(<Home />);

    await screen.findByRole("region", { name: "Your stories" }, { timeout: 6000 });
    const action = await screen.findByRole("button", { name: "Delete my data" });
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

  // Pins that a writer finds the story just started at the top, however far down the list they were.
  it("comes back to the top after a story is started, and to its place after any other", async () => {
    keptStories.keep({ type: "loaded", stories: [summary({ id: "aaaaa" })], nextCursor: null });
    const api = stubApi();
    api.queue("create", jsonResponse(201, { storyId: "abc12" }));

    const first = renderPage(<Home />);
    fireEvent.scroll(scrollingElement(), { target: { scrollTop: 300 } });
    first.unmount();
    const second = renderPage(<Home />);
    expect(scrollingElement().scrollTop).toBe(300);
    second.unmount();

    await storyStart.send({ copyrightTermsVersion: 1, opening: "It began." }, null);
    const third = renderPage(<Home />);
    expect(scrollingElement().scrollTop).toBe(0);

    // Left open under the new story, as in a store app, the page goes to its top too.
    fireEvent.scroll(scrollingElement(), { target: { scrollTop: 300 } });
    api.queue("create", jsonResponse(201, { storyId: "abc13" }));
    await act(() => storyStart.send({ copyrightTermsVersion: 1, opening: "Again." }, null));
    expect(scrollingElement().scrollTop).toBe(0);
    third.unmount();
  });

  // Pins that a list that may be out of date says so, stays, and puts itself right. The region is there
  // first, as a screen reader announces only a change inside one it knows.
  it("says when the list could not be refreshed, until it has been", async () => {
    const api = stubApi();
    keptStories.keep({ type: "loaded", stories: [summary({ id: "aaaaa" })], nextCursor: null });
    api.queue(
      "stories",
      jsonResponse(500, { error: "internal_error" }),
      jsonResponse(200, { stories: [summary({ id: "aaaaa" })], nextCursor: null }),
    );

    renderPage(<Home />);
    const list = screen.getByRole("region", { name: "Your stories" });
    const status = within(list).getByRole("status");
    expect(status).toBeEmptyDOMElement();

    await waitFor(() => {
      expect(status).toHaveTextContent("Couldn’t refresh.Trying again…");
    });
    await waitFor(
      () => {
        expect(status).toBeEmptyDOMElement();
      },
      { timeout: 5000 },
    );
    expect(api.sent("stories")).toHaveLength(2);
    expect(list).toBeInTheDocument();
  });

  // Pins what a returning writer sees on a wide screen: their stories in place of the pitch, a
  // page of them at a time, and a clean slate after signing out. Without it the list, its status
  // lines or the reload after sign-out could break unnoticed.
  it("lists a signed-in writer's stories on a wide screen, pages through them, then signs out", async () => {
    setViewport(1440, 900);
    setSignedIn(true);
    clerk.email = "ana@example.com";
    vi.mocked(clerk.signOut).mockImplementation(() => {
      clerk.isSignedIn = false;

      return Promise.resolve();
    });
    const api = stubApi();
    const failedPage = inFlight();
    api.queue(
      "stories",
      jsonResponse(200, {
        stories: [
          summary({
            id: "aaaaa",
            opening: "Mine to write.",
            openingIsMine: true,
            holderName: "Me",
            isMyTurn: true,
            endsAt: Date.now() + HOUR_MS + 30_000,
            writerCount: 2,
          }),
          summary({
            id: "bbbbb",
            opening: "Ben has it.",
            openingAuthorId: "u2",
            holderName: "Ben",
            endsAt: Date.now() + HOUR_MS,
            writerCount: 3,
          }),
          summary({ id: "ccccc", opening: "Nobody yet." }),
        ],
        nextCursor: "c1",
      }),
      failedPage.response,
      jsonResponse(200, {
        stories: [summary({ id: "ddddd", opening: "Fourth." })],
        nextCursor: null,
      }),
      jsonResponse(200, { stories: [], nextCursor: null }),
    );
    const authorsSeen = vi.fn<(userIds: readonly string[]) => void>();
    const blocks = { blocked: [{ id: "b1", blockedUserId: "u2" }], authorsSeen };
    const { rerender } = renderPage(<Home />, fakeBlocks({ ...blocks, status: "loading" }));
    const user = userEvent.setup();

    // Until the page knows whom the writer blocks it could only hide every opening, so it waits.
    await waitFor(() => {
      expect(authorsSeen).toHaveBeenCalled();
    });
    expect(screen.getByRole("status", { name: "Loading your stories" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Your stories" })).not.toBeInTheDocument();
    rerender(inTheme(<Home />, fakeBlocks(blocks)));

    const region = await screen.findByRole("region", { name: "Your stories" });
    expect(within(region).getByRole("heading", { name: "Your stories" })).toBeInTheDocument();
    const links = within(region).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/aaaaa", "/bbbbb", "/ccccc"]);
    // The status leads each row, above the opening.
    expect(links[0]?.textContent).toMatch(/^Your turn · 1h 0m left\s*Mine to write\./);
    expect(links[1]).toHaveTextContent("Ben’s turn · 3 writers");
    // Ben, whom the writer blocks, opened the second story: its opening is a stand-in, not text.
    expect(links[1]).not.toHaveTextContent("Ben has it.");
    expect(
      within(links[1] ?? document.body).getByRole("img", {
        name: hiddenLabels.opening("blocked"),
      }),
    ).toBeInTheDocument();
    // While the list loads again the page stays, and says nothing yet about an opening it may hide.
    rerender(inTheme(<Home />, fakeBlocks({ ...blocks, blocked: [], status: "loading" })));
    expect(within(region).getAllByRole("link")[1]).toHaveTextContent(/writers…$/);
    // A list that failed offers to load again, and never hides the writer's own opening.
    const tryAgain = vi.fn<() => void>();
    rerender(inTheme(<Home />, fakeBlocks({ ...blocks, status: "failed", tryAgain })));
    expect(within(region).getAllByRole("link")[0]).toHaveTextContent("Mine to write.");
    await user.click(within(region).getByRole("button", { name: "Try again" }));
    expect(tryAgain).toHaveBeenCalledOnce();
    rerender(inTheme(<Home />, fakeBlocks(blocks)));
    // The openings' authors are reported, so a list that predates seeing one is fetched again.
    expect(authorsSeen).toHaveBeenCalledWith(expect.arrayContaining(["u2"]));
    expect(links[2]).toHaveTextContent("Waiting for someone to join");
    expect(screen.queryByRole("heading", { name: PITCH })).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Start a story" })).toHaveLength(1);
    expect(screen.getByText("ana@example.com")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
    // Deleting the account is the last thing on the page.
    expect(screen.getAllByRole("button").at(-1)).toHaveTextContent("Delete my account");

    // A page that fails to load: the button is held while it loads, then the list is unchanged.
    expect(within(region).getByRole("alert")).toHaveTextContent(/^$/);
    await user.click(within(region).getByRole("button", { name: "Show more" }));
    expect(within(region).getByRole("button", { name: "Loading…" })).toBeDisabled();
    expect(within(region).getByRole("alert")).toHaveTextContent(/^$/);
    failedPage.finish(jsonResponse(500, { error: "internal_error" }));
    expect(
      await within(region).findByText("Couldn’t load more stories. Try again."),
    ).toBeInTheDocument();
    expect(within(region).getAllByRole("link")).toHaveLength(3);

    // Tried again, the next page joins the list and the button and the message go.
    await user.click(within(region).getByRole("button", { name: "Show more" }));
    await waitFor(() => {
      expect(within(region).getAllByRole("link")).toHaveLength(4);
    });
    expect(within(region).queryByRole("button")).not.toBeInTheDocument();
    expect(
      within(region).queryByText("Couldn’t load more stories. Try again."),
    ).not.toBeInTheDocument();
    expect(api.sent("stories").map((request) => request.url)).toEqual([
      "/api/stories",
      "/api/stories?cursor=c1",
      "/api/stories?cursor=c1",
    ]);

    // Signing out: the stories load again for the browser that is left.
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: PITCH })).toBeInTheDocument();
    expect(clerk.signOut).toHaveBeenCalledOnce();
    expect(screen.queryByRole("region", { name: "Your stories" })).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "How it works" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Start a story" })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
    expect(screen.queryByText("ana@example.com")).not.toBeInTheDocument();
    expect(api.sent("stories")).toHaveLength(4);
  });

  // Pins that a list that cannot load has its own message and retry, that the form stays usable
  // throughout, and that coming back to the page loads the list again.
  it("recovers when their stories fail to load, and loads them again on coming back", async () => {
    setViewport(820, 1100);
    const api = stubApi();
    api.queue(
      "stories",
      jsonResponse(500, { error: "internal_error" }),
      jsonResponse(200, { stories: [summary({})], nextCursor: null }),
    );
    const { unmount } = renderPage(<Home />);
    const user = userEvent.setup();

    expect(await screen.findByText("Couldn’t load your stories.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: PITCH })).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Start a story" })).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("region", { name: "Your stories" })).toBeInTheDocument();
    expect(screen.queryByText("Couldn’t load your stories.")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Start a story" })).toHaveLength(1);
    expect(api.sent("stories")).toHaveLength(2);
    unmount();

    renderPage(<Home />);
    expect(await screen.findByRole("heading", { name: PITCH })).toBeInTheDocument();

    // The native stack keeps this page under a story, and what was done there can change the list.
    act(() => {
      refocus();
    });
    await waitFor(() => {
      expect(api.sent("stories")).toHaveLength(4);
    });
  });
});

// Clerk tells the page and the API client at once.
function signInAs(userId: string): void {
  clerk.userId = userId;
  setSignedIn(true);
  setSessionSource({
    isLoaded: true,
    isSignedIn: true,
    getToken: () => Promise.resolve(`token_${userId}`),
  });
}

function signOut(): void {
  setSignedIn(false);
  setSessionSource({ isLoaded: true, isSignedIn: false, getToken: () => Promise.resolve(null) });
}

const refused = () => jsonResponse(401, { error: "invalid_session_token" });
const HOLDS_DATA = { displayName: "Ana", holdsData: true };
const APPLE_HEADING = "Remove And\u00A0then from your Apple Account";
const UNFINISHED = "Couldn’t finish deleting. Some of it may already be gone. Try again.";

/** The question the delete button asks, once it has opened. */
async function question(title: string) {
  const dialog = await screen.findByRole("alertdialog", { name: title });

  return within(dialog);
}

type Route = "stories" | "create" | "me" | "delete";
type Reply = Response | Promise<Response>;

function summary(overrides: Partial<StorySummary>): StorySummary {
  return {
    id: "abc12",
    opening: "The lighthouse keeper found a letter.",
    openingAuthorId: "u1",
    holderName: null,
    isMyTurn: false,
    endsAt: null,
    writerCount: 1,
    ...overrides,
  };
}

/** Stubs `fetch`. Each route answers its queued replies in order; the list is then empty. */
function stubApi() {
  const queued: { [route in Route]: Reply[] } = { stories: [], create: [], me: [], delete: [] };
  const sent: { route: Route; url: string }[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    const route = routeOf(url, init?.method);
    sent.push({ route, url });

    return Promise.resolve(queued[route].shift() ?? UNQUEUED[route]());
  });

  return {
    queue: (route: Route, ...replies: Reply[]) => {
      queued[route].push(...replies);
    },
    sent: (route: Route) => sent.filter((request) => request.route === route),
  };
}

/** What each route answers once its queue is empty: nothing to list, and nothing held. */
const UNQUEUED: { [route in Route]: () => Response } = {
  stories: () => jsonResponse(200, { stories: [], nextCursor: null }),
  create: () => jsonResponse(200, { stories: [], nextCursor: null }),
  me: () => jsonResponse(200, { displayName: null, holdsData: false }),
  delete: () => new Response(null, { status: 204 }),
};

function routeOf(url: string, method: string | undefined): Route {
  if (url === "/api/users/me") {
    return method === "DELETE" ? "delete" : "me";
  }

  return method === "POST" ? "create" : "stories";
}

/** A request the test settles itself, so it can look at the screen while the request is in flight. */
function inFlight() {
  const { promise, resolve } = Promise.withResolvers<Response>();

  return { response: promise, finish: resolve };
}
