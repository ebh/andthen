import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Keyboard } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { jsonResponse } from "../../client/testing/testFixtures";
import type { StorySummary } from "../../shared/api";
import { clerk, resetClerk, setSignedIn } from "../testing/clerkStub";
import { UNNOTICED_WAIT_MS } from "../../client/hooks/useHasWaited";
import { keptStories } from "../../client/services/myStories";
import { NewStory } from "./NewStory";
import { push, refocus } from "../testing/routerStub";
import { hiddenLabels } from "../../client/platform/platformHiddenLabels";
import { keyboardClearance } from "../testing/keyboardClearanceStub";
import { fakeBlocks, inTheme, renderPage, scrollingElement } from "../testing/testRender";
import { setScreen } from "../testing/testScreen";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("@clerk/expo", async () => (await import("../testing/clerkStub")).clerkModule);
vi.mock(
  "../shell/useKeepAboveKeyboard",
  async () => (await import("../testing/keyboardClearanceStub")).keyboardClearanceModule,
);

vi.setConfig({ testTimeout: 15_000 });

const HOUR_MS = 60 * 60 * 1000;
const PITCH = /write it together/i;

beforeEach(() => {
  resetClerk();
  push.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// The wording of each name failure is messages.test.ts's, how a name is read is userName.test.ts's,
// and how a passage is counted and trimmed is validation.test.ts's. These sessions check that the
// screen shows one case of each, in the order a person meets them.
describe("NewStory", () => {
  // Pins the first visit: nothing is offered until the browser has answered, every way a submit
  // can fail leaves the form usable, and a stale name is fixed by reloading it. Without it a
  // submit could go out before the name is known, or an error could leave the form stuck.
  it("walks a new writer on a phone from loading to a started story", async () => {
    const api = stubApi();
    const stories = inFlight();
    const me = inFlight();
    const offline = inFlight();
    const staleName = inFlight();
    api.queue("stories", stories.response);
    api.queue("me", me.response, jsonResponse(200, { displayName: "Ada" }));
    api.queue(
      "create",
      offline.response,
      staleName.response,
      jsonResponse(201, { storyId: "abc12" }),
    );
    renderPage(<NewStory />);
    const user = userEvent.setup();

    // Loading: the form waits with the pitch, the list and the name, which decide where it goes.
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("And then…");
    expect(screen.queryByLabelText("Opening passage")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: PITCH })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Your stories" })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("status", { name: "Loading your stories" })).getByRole(
        "progressbar",
        { name: "Loading your stories" },
      ),
    ).toBeInTheDocument();

    // Loaded with nothing to list: the pitch, the sign-in offer and the name field.
    stories.finish(jsonResponse(200, { stories: [], nextCursor: null }));
    me.finish(jsonResponse(200, { displayName: null }));
    const name = await screen.findByRole("textbox", { name: "Your name" });
    const opening = screen.getByLabelText("Opening passage");
    const start = screen.getByRole("button", { name: "Start the story" });
    expect(screen.getByRole("heading", { name: "Start a story" })).toBeInTheDocument();
    expect(screen.getByText("280 left")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: PITCH })).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Loading your stories" })).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "How it works" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Your stories" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
    expect(screen.getByRole("link", { name: "support@andthen.page" })).toHaveAttribute(
      "href",
      "mailto:support@andthen.page",
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(start).toBeDisabled();
    await user.type(opening, "  It began. ");
    expect(start).toBeEnabled();

    // No name: asked for before any request goes out.
    await user.click(start);
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a name.");
    expect(api.sent("create")).toEqual([]);

    // Enter submits. While the request is held the button says so, the last error is gone, and a
    // second Enter sends nothing more. The name and the passage go out trimmed.
    await user.type(name, "  Ada ");
    await user.type(name, "{Enter}");
    const starting = await screen.findByRole("button", { name: "Starting…" });
    expect(starting).toHaveAttribute("aria-busy", "true");
    expect(starting).toBeEnabled();
    expect(screen.getByRole("alert")).toHaveTextContent(/^$/);
    await user.type(name, "{Enter}");
    expect(api.sent("create")).toHaveLength(1);
    expect(api.sent("create")[0]?.body).toBe(
      JSON.stringify({ displayName: "Ada", opening: "It began." }),
    );

    // Offline: the typed text stays, the name is not reloaded and the button works again.
    offline.fail(new TypeError("offline"));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Can’t reach the server. Check your connection and try again.",
      );
    });
    expect(start).toBeEnabled();
    expect(name).toHaveValue("  Ada ");
    expect(opening).toHaveValue("  It began. ");
    expect(api.sent("me")).toHaveLength(1);
    expect(push).not.toHaveBeenCalled();

    // Exactly at the limit is fine. One over is flagged once, the start button held, and Enter
    // sends nothing.
    await user.clear(opening);
    await user.click(opening);
    await user.paste("x".repeat(280));
    expect(screen.getByText("0 left")).toBeInTheDocument();
    expect(start).toBeEnabled();
    await user.type(opening, "x");
    expect(screen.getByText("1 over")).toBeInTheDocument();
    expect(opening).toHaveAttribute("aria-invalid", "true");
    expect(opening).toHaveAccessibleDescription("1 over");
    expect(start).toBeDisabled();
    await user.type(name, "{Enter}");
    expect(api.sent("create")).toHaveLength(1);
    await user.clear(opening);
    await user.type(opening, "It began.");
    expect(screen.getByText("271 left")).toBeInTheDocument();

    // The name was set elsewhere: the server refuses the one sent, and the form reloads the name.
    await user.click(start);
    staleName.finish(jsonResponse(400, { error: "bad_request" }));
    await waitFor(() => {
      expect(screen.queryByLabelText("Your name")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Check your name and try again.");
    expect(api.sent("me")).toHaveLength(2);
    await waitFor(() => {
      expect(start).toBeEnabled();
    });

    // Sent again, the request carries no name, the keyboard goes down and the app opens the story.
    // A keyboard left up would still cover this page when the writer swipes back to it.
    const dismiss = vi.spyOn(Keyboard, "dismiss");
    await user.click(start);
    await waitFor(() => {
      expect(push).toHaveBeenCalledWith("/abc12");
    });
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(api.sent("create")[2]?.body).toBe(JSON.stringify({ opening: "It began." }));
  });

  // Pins that signing in gives the page a new scroll view. On iOS the old one, revealed again by
  // `dismissTo` from /sign-in, hit-tests the page too high until it is scrolled, so the first tap
  // after signing in (such as Sign out) lands on nothing. The page's state resets with it.
  // Pins that the form tells the keyboard hook all it scrolls by, for the opening passage only. Without it
  // "Start the story" ends up behind the keyboard.
  it("reports the opening's focus, typing, caret and size, and not the name's", async () => {
    stubApi();
    renderPage(<NewStory />);
    const user = userEvent.setup();

    await user.type(await screen.findByRole("textbox", { name: "Your name" }), "Ada");
    expect(keyboardClearance.onFocus).not.toHaveBeenCalled();

    const opening = screen.getByRole("textbox", { name: "Opening passage" });
    await user.type(opening, "Once");
    // jsdom reports no caret that only moves.
    fireEvent.select(opening);
    await user.tab();

    expect(keyboardClearance.onFocus).toHaveBeenCalledOnce();
    expect(keyboardClearance.onType).toHaveBeenLastCalledWith("Once");
    expect(keyboardClearance.onCaretMove).toHaveBeenLastCalledWith(4);
    // jsdom lays nothing out, so only the first layout arrives.
    expect(keyboardClearance.onTargetLayout).toHaveBeenCalledExactlyOnceWith(expect.anything(), "");
    expect(keyboardClearance.onBlur).toHaveBeenCalledOnce();
  });

  // Pins that one request that never answers can't take the form away for good.
  it("shows the form after a while when an answer does not come", async () => {
    vi.useFakeTimers();
    try {
      const api = stubApi();
      api.queue("stories", inFlight().response);
      api.queue("me", inFlight().response);
      renderPage(<NewStory />);

      await act(() => vi.advanceTimersByTimeAsync(UNNOTICED_WAIT_MS - 1));
      expect(screen.queryByLabelText("Opening passage")).not.toBeInTheDocument();

      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(screen.getByLabelText("Opening passage")).toBeInTheDocument();
      expect(screen.getByText("Loading…")).toHaveStyle({ opacity: 1 });
    } finally {
      vi.useRealTimers();
    }
  });

  // Pins that a writer finds the story just started at the top, however far down the form was.
  it("comes back to the top after a story is started, and to its place after any other", async () => {
    const api = stubApi();
    api.queue(
      "me",
      jsonResponse(200, { displayName: "Ada" }),
      jsonResponse(200, { displayName: "Ada" }),
    );
    api.queue("create", jsonResponse(201, { storyId: "abc12" }));
    const user = userEvent.setup();

    const first = renderPage(<NewStory />);
    await screen.findByLabelText("Opening passage");
    fireEvent.scroll(scrollingElement(), { target: { scrollTop: 300 } });
    first.unmount();

    const second = renderPage(<NewStory />);
    expect(scrollingElement().scrollTop).toBe(300);
    await user.type(await screen.findByLabelText("Opening passage"), "It began.");
    await user.click(screen.getByRole("button", { name: "Start the story" }));
    await waitFor(() => {
      expect(push).toHaveBeenCalledWith("/abc12");
    });
    fireEvent.scroll(scrollingElement(), { target: { scrollTop: 280 } });
    second.unmount();

    renderPage(<NewStory />);
    expect(scrollingElement().scrollTop).toBe(0);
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

    renderPage(<NewStory />);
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

  it("starts the page afresh when sign-in state changes", async () => {
    const api = stubApi();
    api.queue("stories", jsonResponse(200, { stories: [], nextCursor: null }));
    api.queue("me", jsonResponse(200, { displayName: "Ana" }));
    renderPage(<NewStory />);
    const user = userEvent.setup();
    const opening = await screen.findByLabelText("Opening passage");
    await user.type(opening, "A draft.");
    expect(opening).toHaveValue("A draft.");

    clerk.email = "ana@example.com";
    act(() => {
      setSignedIn(true);
    });

    expect(await screen.findByLabelText("Opening passage")).toHaveValue("");
  });

  // Pins what a returning writer sees on a wide screen: their stories in place of the pitch, a
  // page of them at a time, and a clean slate after signing out. Without it the list, its status
  // lines or the reload after sign-out could break unnoticed.
  it("lists a signed-in writer's stories on a wide screen, pages through them, then signs out", async () => {
    setScreen({ wide: true, hover: true });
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
    api.queue("me", jsonResponse(200, { displayName: "Ana" }));
    const authorsSeen = vi.fn<(userIds: readonly string[]) => void>();
    const blocks = { blocked: [{ id: "b1", blockedUserId: "u2" }], authorsSeen };
    const { rerender } = renderPage(<NewStory />, fakeBlocks({ ...blocks, status: "loading" }));
    const user = userEvent.setup();

    // Until the page knows whom the writer blocks it could only hide every opening, so it waits.
    await waitFor(() => {
      expect(authorsSeen).toHaveBeenCalled();
    });
    expect(screen.getByRole("status", { name: "Loading your stories" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Your stories" })).not.toBeInTheDocument();
    rerender(inTheme(<NewStory />, fakeBlocks(blocks)));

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
    rerender(inTheme(<NewStory />, fakeBlocks({ ...blocks, blocked: [], status: "loading" })));
    expect(within(region).getAllByRole("link")[1]).toHaveTextContent(/writers…$/);
    // A list that failed offers to load again, and never hides the writer's own opening.
    const tryAgain = vi.fn<() => void>();
    rerender(inTheme(<NewStory />, fakeBlocks({ ...blocks, status: "failed", tryAgain })));
    expect(within(region).getAllByRole("link")[0]).toHaveTextContent("Mine to write.");
    await user.click(within(region).getByRole("button", { name: "Try again" }));
    expect(tryAgain).toHaveBeenCalledOnce();
    rerender(inTheme(<NewStory />, fakeBlocks(blocks)));
    // The openings' authors are reported, so a list that predates seeing one is fetched again.
    expect(authorsSeen).toHaveBeenCalledWith(expect.arrayContaining(["u2"]));
    expect(links[2]).toHaveTextContent("Waiting for someone to join");
    expect(screen.queryByRole("heading", { name: PITCH })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Start a new story" })).toBeInTheDocument();
    expect(screen.getByText("ana@example.com")).toBeInTheDocument();
    expect(screen.queryByLabelText("Your name")).not.toBeInTheDocument();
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

    // Signing out: the stories and the name load again for the browser that is left.
    api.queue("me", jsonResponse(200, { displayName: null }));
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: PITCH })).toBeInTheDocument();
    expect(clerk.signOut).toHaveBeenCalledOnce();
    expect(screen.queryByRole("region", { name: "Your stories" })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "How it works" }))
        .getAllByRole("listitem")
        .map((step) => step.textContent),
    ).toEqual([
      "1Start with an opening passage",
      "2Invite friends with a link",
      "3Take turns, up to 280 characters each",
    ]);
    expect(screen.getByRole("heading", { name: "Start a story" })).toBeInTheDocument();
    expect(await screen.findByLabelText("Your name")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
    expect(screen.queryByText("ana@example.com")).not.toBeInTheDocument();
    expect(api.sent("stories")).toHaveLength(4);
    expect(api.sent("me")).toHaveLength(2);
  });

  // Pins that a list that cannot load has its own message and retry, that the form stays usable
  // throughout, and that coming back to the page loads the list again.
  it("recovers when their stories fail to load, and loads them again on coming back", async () => {
    const api = stubApi();
    api.queue(
      "stories",
      jsonResponse(500, { error: "internal_error" }),
      jsonResponse(200, { stories: [summary({})], nextCursor: null }),
    );
    const { unmount } = renderPage(<NewStory />);
    const user = userEvent.setup();

    expect(await screen.findByText("Couldn’t load your stories.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: PITCH })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Start a story" })).toBeInTheDocument();
    expect(await screen.findByLabelText("Your name")).toBeInTheDocument();
    expect(screen.getByLabelText("Opening passage")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("region", { name: "Your stories" })).toBeInTheDocument();
    expect(screen.queryByText("Couldn’t load your stories.")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Start a new story" })).toBeInTheDocument();
    expect(api.sent("stories")).toHaveLength(2);
    unmount();

    renderPage(<NewStory />);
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

type Route = "stories" | "me" | "create";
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

/**
 * Stubs `fetch` for the three calls the page makes. Each route answers its queued replies in
 * order, then a default: no stories, a user with no name, and an error for a create nobody queued.
 */
function stubApi() {
  const queued: { [route in Route]: Reply[] } = { stories: [], me: [], create: [] };
  const sent: { route: Route; url: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    const route = routeOf(url, init);
    sent.push({ route, url, body: init?.body });

    return Promise.resolve(queued[route].shift() ?? defaultReply(route));
  });

  return {
    queue: (route: Route, ...replies: Reply[]) => {
      queued[route].push(...replies);
    },
    sent: (route: Route) => sent.filter((request) => request.route === route),
  };
}

function routeOf(url: string, init: RequestInit | undefined): Route {
  if (url === "/api/users/me") {
    return "me";
  }

  return init?.method === "POST" ? "create" : "stories";
}

function defaultReply(route: Route): Response {
  if (route === "create") {
    throw new Error("A create nobody queued reached the server.");
  }

  return route === "me"
    ? jsonResponse(200, { displayName: null })
    : jsonResponse(200, { stories: [], nextCursor: null });
}

/** A request the test settles itself, so it can look at the screen while the request is in flight. */
function inFlight() {
  const { promise, resolve, reject } = Promise.withResolvers<Response>();

  return { response: promise, finish: resolve, fail: reject };
}
