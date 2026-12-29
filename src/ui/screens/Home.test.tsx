import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { inFlight, jsonResponse } from "../../client/testing/testFixtures";
import type { StorySummary } from "../../shared/api";
import { stubApi } from "../testing/apiStub";
import { resetClerk, signInAs, signOut } from "../testing/clerkStub";
import { dropKeptValues } from "../../client/services/keptValue";
import { dataDeletion, type Deleter } from "../../client/services/dataDeletion";
import { keptStories } from "../../client/services/myStories";
import { storyStart } from "../../client/services/storyStart";
import { Home } from "./Home";
import { Settings } from "./Settings";
import { refocus } from "../testing/routerStub";
import { hiddenLabels } from "../../client/platform/platformHiddenLabels";
import { fakeBlocks, inTheme, renderPage, scrollingElement } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("@clerk/expo", async () => (await import("../testing/clerkStub")).clerkModule);

vi.setConfig({ testTimeout: 15_000 });

const HOUR_MS = 60 * 60 * 1000;
const PITCH = /write it together/i;

const nothing = (): Promise<void> => Promise.resolve();
/** Someone with no account, who deletes what their device holds. */
const DEVICE: Deleter = {
  account: false,
  userId: null,
  apple: false,
  signedInUserId: () => null,
  forgetAlerts: nothing,
  signOut: nothing,
  recheckAccount: nothing,
};

beforeEach(() => {
  dataDeletion.finish();
  resetClerk();
  dropKeptValues();
  signOut();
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
    // Nothing is held of a first visitor, so there is nothing to offer to delete.
    expect(screen.queryByRole("button", { name: /^Delete/ })).not.toBeInTheDocument();

    // One way to start, docked on a phone, and the steps one under another.
    expect(screen.getAllByRole("link", { name: "Start a story" })).toHaveLength(1);
    expect(steps()).not.toHaveStyle({ flexDirection: "row" });

    // A phone on its side is as wide as a tablet, and keeps a phone's type.
    const sizes = () =>
      [screen.getByRole("heading", { name: PITCH }), screen.getByText(/^One person starts/)].map(
        (words) => getComputedStyle(words).fontSize,
      );
    const upright = sizes();
    expect(upright[1]).toBe("var(--f-size-lg)");
    act(() => {
      setViewport(844, 390);
    });
    expect(sizes()).toEqual(upright);
    act(() => {
      setViewport(834, 1210);
    });
    expect(sizes()).not.toContain(upright[0]);
    expect(sizes()).not.toContain(upright[1]);
    expect(sizes()[1]).toBe("var(--f-size-xl)");
    expect(screen.getAllByRole("link", { name: "Start a story" })).toHaveLength(1);
    expect(steps()).not.toHaveStyle({ flexDirection: "row" });

    // A desk sets the steps side by side, offers the sign-in once, and its wordmark goes nowhere.
    act(() => {
      setViewport(1440, 900);
    });
    expect(steps()).toHaveStyle({ flexDirection: "row" });
    expect(screen.getAllByText("Already have stories?")).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Start a story" })).toHaveLength(1);
    expect(screen.queryByRole("link", { name: /And then/ })).not.toBeInTheDocument();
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

    // So it does when a deletion under way in Settings, over it, drops what it shows.
    const before = scrollingElement();
    act(dropKeptValues);
    expect(scrollingElement()).not.toBe(before);

    // And signing in starts a new page, which a store app would otherwise leave drawn too high.
    const signedOut = scrollingElement();
    act(() => {
      signInAs("user_ana");
    });
    expect(scrollingElement()).not.toBe(signedOut);
    third.unmount();
  });

  // Pins that news of a deletion moves nothing under the finger of someone reading their list, and that
  // it can be put away.
  it("says how a deletion ended over the foot of the page, until it is closed", async () => {
    keptStories.keep({ type: "loaded", stories: [summary({ id: "aaaaa" })], nextCursor: null });
    stubApi().queue("delete", jsonResponse(500, {}));
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    renderPage(<Home />);
    const listScroller = scrollingElement();
    fireEvent.scroll(listScroller, { target: { scrollTop: 300 } });

    await act(() => dataDeletion.run(DEVICE));

    const said = screen.getByText("Couldn’t finish deleting.");
    expect(listScroller).not.toContainElement(said);
    expect(scrollingElement()).toBe(listScroller);
    expect(listScroller.scrollTop).toBe(300);
    expect(scrolled).not.toHaveBeenCalled();

    await userEvent.setup().click(screen.getByRole("button", { name: "Close message" }));
    expect(said).not.toBeInTheDocument();
  });

  // Pins that Settings opens with what it knows of the user, and not with room for what may come.
  it("asks for what Settings shows as soon as it opens", async () => {
    const api = stubApi();
    api.queue("stories", inFlight().response);
    renderPage(<Home />);

    await waitFor(() => {
      expect(api.sent("me")).toHaveLength(1);
    });
  });

  it("tells nobody that the account they have just signed in to is deleted", async () => {
    const api = stubApi();
    api.queue("delete", new Response(null, { status: 204 }));
    renderPage(<Home />);
    await act(() => dataDeletion.run(DEVICE));
    expect(await screen.findByText("Your data is deleted.")).toBeInTheDocument();
    // There is nothing more to see of it.
    expect(screen.queryByRole("link", { name: /details|Open Settings/ })).not.toBeInTheDocument();

    act(() => {
      signInAs("user_ben");
    });

    expect(screen.queryByText("Your data is deleted.")).not.toBeInTheDocument();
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
  // page of them at a time, and a clean slate once their session ends, wherever they signed out.
  it("lists a signed-in writer's stories on a wide screen, pages through them, until they sign out", async () => {
    setViewport(1440, 900);
    signInAs("user_ana");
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
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();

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

    // They sign out, in Settings or in another tab: the stories load again for the browser that is left.
    act(() => {
      signOut();
    });
    expect(await screen.findByRole("heading", { name: PITCH })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Your stories" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Start a story" })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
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

function steps(): HTMLElement {
  return screen.getByRole("list", { name: "How it works" });
}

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
