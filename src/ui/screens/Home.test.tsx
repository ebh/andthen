import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { jsonResponse } from "../../client/testing/testFixtures";
import type { StorySummary } from "../../shared/api";
import { clerk, resetClerk, setSignedIn } from "../testing/clerkStub";
import { keptStories } from "../../client/services/myStories";
import { storyStart } from "../../client/services/storyStart";
import { Home } from "./Home";
import { refocus } from "../testing/routerStub";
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
  keptStories.drop();
  setViewport(390, 844);
});

afterEach(() => {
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

type Route = "stories" | "create";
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
  const queued: { [route in Route]: Reply[] } = { stories: [], create: [] };
  const sent: { route: Route; url: string }[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    const route = init?.method === "POST" ? "create" : "stories";
    sent.push({ route, url });

    return Promise.resolve(
      queued[route].shift() ?? jsonResponse(200, { stories: [], nextCursor: null }),
    );
  });

  return {
    queue: (route: Route, ...replies: Reply[]) => {
      queued[route].push(...replies);
    },
    sent: (route: Route) => sent.filter((request) => request.route === route),
  };
}

/** A request the test settles itself, so it can look at the screen while the request is in flight. */
function inFlight() {
  const { promise, resolve } = Promise.withResolvers<Response>();

  return { response: promise, finish: resolve };
}
