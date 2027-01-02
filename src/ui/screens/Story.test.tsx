import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hiddenLabels } from "../../client/platform/platformHiddenLabels";
import {
  ME,
  OTHER,
  inFlight,
  jsonResponse,
  noContentResponse,
  storyView,
} from "../../client/testing/testFixtures";
import { drafts } from "../../client/services/drafts";
import { setSessionSource } from "../../client/services/sessionToken";
import { clerk, resetClerk, setSignedIn } from "../testing/clerkStub";
import { STORY_WAIT_LIMIT_MS } from "../../client/services/requestLimit";
import { storyAfterSignIn } from "../../client/services/storyAfterSignIn";
import { params, push } from "../testing/routerStub";
import { Story } from "./Story";
import { fakeBlocks, inTheme, renderPage } from "../testing/testRender";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);

// A story that failed to load is loaded again by itself, which would race with the presses here.
// story.test.ts covers it.
vi.mock("../../client/platform/platformRetryChance", () => ({
  isAppHidden: () => true,
  onRetryChance: () => () => undefined,
}));

// A page saves how far its reader got two seconds later, which could be in the middle of another test.
vi.mock("../../client/services/lastReadPassage", () => ({
  lastReadPassage: { reach: () => undefined },
}));

// A loaded story opens a live socket; its logic is covered in live.test.ts and storyLive.jsdom.test.ts.
vi.mock("../../client/services/storyLive", () => ({
  startStoryLive: () => ({ setTurnEnd: () => undefined, stop: () => undefined }),
}));

beforeEach(() => {
  resetClerk();
  window.localStorage.clear();
  window.sessionStorage.clear();
  params["storyId"] = "abc12";
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const view = storyView({ participants: [ME, OTHER], holderId: OTHER, lastWriterId: ME });
const NOT_PARTICIPANT = { error: "not_participant" };
const STORY_TO_JOIN = {
  error: "not_participant",
  opening: "The bell rang <b>once</b>.",
  openingAuthorId: "u2",
  writerNames: ["Ada", "Ben"],
};
const REFUSED_SESSION = { error: "invalid_session_token" };
const LEFT_STORY = {
  error: "left_story",
  participantId: ME,
  displayName: "Ana",
  opening: "The bell rang once.",
  openingAuthorId: "u2",
};

// Which screen a story's address shows is useStory's (nextLoad); what a join or rejoin result
// means is joinOutcome's; the wording of a name failure is messages.test.ts's. These sessions
// check that each screen shows one case of each, in the order a person meets them.
describe("Story", () => {
  // Pins the loading and failure screens of an address that is a story: a status while the story
  // loads, a failed load that can be tried again, and the lookup by lowercase ID. Without it a
  // failed load would leave a blank page, or an uppercase address would ask for the wrong story.
  it("loads the story of a joined writer, offering another try after a failure", async () => {
    params["storyId"] = "ABC12";
    const api = stubApi();
    const loading = inFlight();
    const second = inFlight();
    api.queue("story", loading.response, second.response);
    renderPage(<Story />);
    const user = userEvent.setup();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("And then…");
    expect(screen.getByText("Opening the story…")).toBeInTheDocument();

    loading.fail(new TypeError("offline"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Can’t reach the server");
    expect(screen.queryByText("Opening the story…")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    const trying = await screen.findByRole("button", { name: "Trying…" });
    expect(trying).toHaveFocus();
    expect(trying).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("Opening the story…")).toHaveAttribute("role", "status");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    second.finish(jsonResponse(200, view));

    expect(await screen.findByRole("region", { name: "The story so far" })).toBeInTheDocument();
    expect(api.urls("story")).toEqual(["/api/stories/abc12", "/api/stories/abc12"]);
  });

  it("says the server hasn't answered when a load runs out of time", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("fetch", () => new Promise(() => undefined));
    renderPage(<Story />);

    await act(() => vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "The server hasn’t answered yet. Wait a moment, or try again.",
    );
  });

  // Pins that a load the server rejects names what failed, where the generic message would not.
  it("says the story couldn’t load when the server fails the request", async () => {
    const api = stubApi();
    api.queue("story", jsonResponse(500, { error: "internal_error" }));
    renderPage(<Story />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t load the story. Try again.",
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  // Pins both not-found pages in one session: a story the server doesn't know, and an address
  // that is no story ID at all, which must not reach the server. This is also the page the
  // `+not-found` route shows. Without it a bad link would show a blank page or a server error.
  it("says a missing story doesn't exist, and an address that is no story ID has nothing", async () => {
    const api = stubApi();
    api.queue("story", jsonResponse(404, { error: "not_found" }));
    const { rerender } = renderPage(<Story />);

    expect(await screen.findByText(/There’s no story at this address/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("And then…");
    expect(screen.getByRole("heading", { level: 2, name: "No story here" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start a story" })).toHaveAttribute(
      "href",
      "/new-story",
    );
    expect(screen.getByRole("link", { name: "And then…" })).toHaveAttribute("href", "/");

    params["storyId"] = "nowhere";
    rerender(inTheme(<Story />));

    expect(screen.getByRole("heading", { name: "Nothing here" })).toBeInTheDocument();
    expect(screen.queryByText(/There’s no story at this address/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start a story" })).toHaveAttribute(
      "href",
      "/new-story",
    );
    expect(api.urls("story")).toEqual(["/api/stories/abc12"]);
  });

  // Pins the join form for a browser with no name: nothing is offered until the name is known,
  // an empty name is refused before any request, a name the server refuses leaves the form
  // usable, and a join opens the board. Without it a join could go out before the name is known
  // or after a failure the writer can't recover from.
  it("asks a new writer for a name, then shows the board after joining", async () => {
    const api = stubApi();
    const me = inFlight();
    const joining = inFlight();
    api.queue("story", jsonResponse(403, NOT_PARTICIPANT));
    api.queue("me", me.response);
    api.queue("join", joining.response, jsonResponse(201, { participantId: ME }));
    api.queue("story", jsonResponse(200, view));
    renderPage(<Story />);
    const user = userEvent.setup();

    // An older Worker says nothing of the story. The name is still loading: no field, and a press does
    // nothing.
    expect(await screen.findByRole("heading", { name: "Join this story" })).toBeInTheDocument();
    expect(screen.getByText(/^Someone shared this story with you\./)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Loading…");
    await user.click(screen.getByRole("button", { name: "Agree and join" }));
    expect(screen.queryByLabelText("Your name")).not.toBeInTheDocument();

    // No name yet: the page says what is missing, and a press on the button goes to it. A press from
    // there says so again, and nothing is sent.
    me.finish(jsonResponse(200, { displayName: null }));
    const name = await screen.findByLabelText("Your name");
    expect(screen.getByText("Add your name to join.")).toBeInTheDocument();
    expect(name).toHaveAccessibleDescription(/^Others see it next to your passages\./);
    await user.click(screen.getByRole("button", { name: "Agree and join" }));
    expect(name).toHaveFocus();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Agree and join" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a name.");
    expect(api.sent("join")).toEqual([]);

    // Held in flight: the button says so, the last error is gone, a second press sends nothing and the
    // name goes out trimmed.
    await user.type(name, "  Sam ");
    expect(screen.queryByText("Add your name to join.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Agree and join" }));
    const joiningButton = await screen.findByRole("button", { name: "Joining…" });
    expect(joiningButton).toHaveAttribute("aria-busy", "true");
    await user.click(joiningButton);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(api.sent("join")).toEqual([
      {
        url: "/api/stories/abc12/participants",
        body: JSON.stringify({ displayName: "Sam", copyrightTermsVersion: 1 }),
      },
    ]);

    // The name is taken: the message beside the field has the sign-in, and the writer can try another.
    expect(screen.getByText("Already writing in this story?")).toBeInTheDocument();
    joining.finish(jsonResponse(409, { error: "name_taken" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This story already has a writer called Sam. Pick another name, or sign in if that’s you.",
    );
    expect(name).toHaveFocus();
    expect(name).toHaveValue("  Sam ");
    expect(screen.queryByText("Already writing in this story?")).not.toBeInTheDocument();
    const signIn = screen.getByRole("link", { name: "Sign in" });
    expect(signIn).toHaveAttribute("href", "/sign-in?from=story");
    await user.click(signIn);
    expect(storyAfterSignIn.read()).toBe("abc12");
    expect(api.sent("me")).toHaveLength(1);

    // Return in the field joins too.
    await user.type(name, "my{Enter}");

    expect(await screen.findByRole("region", { name: "The story so far" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Join this story" })).not.toBeInTheDocument();
    expect(api.sent("join")).toHaveLength(2);
    expect(api.urls("story")).toHaveLength(2);
  });

  // Pins the join form for someone whose name is filled in: the check can fail and be retried, the
  // name gets a field only once somebody else here has it, and a full story ends the attempts.
  // Without it two people of one name could not write together, or a full story would invite
  // endless retries.
  it("lets a writer with a name join, asks for another where it is taken, and stops at a full story", async () => {
    setSignedIn(true);
    const api = stubApi();
    api.queue("story", jsonResponse(403, NOT_PARTICIPANT));
    api.queue(
      "me",
      jsonResponse(500, { error: "internal_error" }),
      jsonResponse(200, { displayName: "Ana" }),
    );
    api.queue("join", jsonResponse(409, { error: "name_taken" }));
    api.queue(
      "join",
      jsonResponse(500, { error: "internal_error" }),
      jsonResponse(409, { error: "story_full" }),
    );
    renderPage(<Story />);
    const user = userEvent.setup();

    // The name can't be checked: the writer is offered a retry and the join is held back.
    expect(await screen.findByText("Couldn’t check your name.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Agree and join" }));
    expect(api.sent("join")).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Try again" }));

    // Someone signed in is not asked to sign in.
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();

    // A known name needs no field.
    expect(await screen.findByText(/^You’ll join as/)).toHaveTextContent("You’ll join as Ana.");
    expect(screen.queryByLabelText("Your name")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Agree and join" }));

    // Somebody else here has it, so the field comes with the name in it, and asks how far a new one goes.
    const name = await screen.findByLabelText("Your name");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This story already has a writer called Ana. Pick another name to use here.",
    );
    expect(name).toHaveFocus();
    expect(name).toHaveValue("Ana");
    expect(screen.queryByText(/^You’ll join as/)).not.toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Use the new name in" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "This story only" })).toBeChecked();
    expect(api.sent("join")[0]?.body).toBe(
      JSON.stringify({ displayName: "Ana", copyrightTermsVersion: 1 }),
    );
    await user.clear(name);
    expect(screen.getByText("Add your name to join.")).toBeInTheDocument();
    // Settings can't change a name that is for this story only, so the hint does not send them there.
    expect(screen.getByText("Others see it next to your passages.")).toBeInTheDocument();

    // Anything else that goes wrong shows by the button, and the join can be tried again.
    await user.type(name, "Sam");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Agree and join" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn’t work.");

    // A full story stays full: the page says so, and offers a new one in place of the join.
    await user.click(screen.getByRole("button", { name: "Agree and join" }));

    expect(await screen.findByRole("heading", { name: "This story is full" })).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent(/^It has 50 writers/);
    expect(screen.queryByRole("button", { name: "Agree and join" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Your name")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start a story" })).toHaveAttribute(
      "href",
      "/new-story",
    );
    expect(api.sent("join")[1]?.body).toBe(
      JSON.stringify({
        displayName: "Sam",
        useDisplayNameIn: "this_story",
        copyrightTermsVersion: 1,
      }),
    );
  });

  // Pins that someone who takes a new name everywhere hears of the stories that could not take it. The
  // story they have just joined shows nothing of it.
  it("says which of the joiner's stories keep their old name, until that is closed", async () => {
    const api = stubApi();
    api.queue("story", jsonResponse(403, NOT_PARTICIPANT));
    api.queue("me", jsonResponse(200, { displayName: "Ana" }));
    const kept = {
      storyId: "def34",
      displayName: "Ana",
      opening: "Once.",
      openingAuthorId: "u9",
      openingIsMine: false,
    };
    api.queue(
      "join",
      jsonResponse(409, { error: "name_taken" }),
      jsonResponse(201, { participantId: ME, storiesWithNameTaken: [kept] }),
    );
    api.queue(
      "story",
      jsonResponse(
        200,
        storyView({ participants: [ME, OTHER], holderId: ME, lastWriterId: OTHER }),
      ),
    );
    renderPage(<Story />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Agree and join" }));
    const name = await screen.findByLabelText("Your name");
    await user.clear(name);
    await user.type(name, "Sam");
    await user.click(screen.getByRole("radio", { name: "All my stories, past ones too" }));
    await user.click(screen.getByRole("button", { name: "Agree and join" }));

    expect(await screen.findByRole("region", { name: "The story so far" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "You still have your old name in one other story, because it already has a writer called Sam.",
      ),
    ).toBeInTheDocument();
  });

  // Pins what someone may see before they join: the opening, as plain text, and who is writing. A
  // blocked author's words stay hidden here too, and the page waits to know whose those are.
  it("shows someone the opening and the writers of the story they were invited to", async () => {
    const api = stubApi();
    api.queue("story", jsonResponse(403, STORY_TO_JOIN));
    api.queue("me", jsonResponse(200, { displayName: "Ana" }));
    const { rerender } = renderPage(<Story />, fakeBlocks({ vouchesFor: () => false }));
    await vi.waitFor(() => {
      expect(api.urls("story")).toHaveLength(1);
    });
    await act(async () => Promise.resolve());
    expect(screen.queryByRole("heading", { name: "Join this story" })).not.toBeInTheDocument();

    rerender(inTheme(<Story />, fakeBlocks()));
    expect(screen.getByRole("heading", { name: "Join this story" })).toBeInTheDocument();
    expect(screen.getByText("The bell rang <b>once</b>.")).toBeInTheDocument();
    expect(screen.getByText(/^Ada and Ben are writing this story\./)).toBeInTheDocument();

    rerender(inTheme(<Story />, fakeBlocks({ blocked: [{ id: "b1", blockedUserId: "u2" }] })));
    expect(screen.queryByText("The bell rang <b>once</b>.")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: hiddenLabels.opening("blocked") })).toBeInTheDocument();
  });

  it("offers a new story in place of one that is full already", async () => {
    const api = stubApi();
    const writerNames = Array.from({ length: 50 }, (_, index) => `W${index.toString()}`);
    api.queue("story", jsonResponse(403, { ...STORY_TO_JOIN, writerNames }));
    api.queue("me", jsonResponse(200, { displayName: "Ana" }));
    renderPage(<Story />);

    expect(await screen.findByRole("heading", { name: "This story is full" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start a story" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Agree and join" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  // Pins that a page opens on its spinner, not on a story whose every other passage is hidden, and
  // that it then stays: a list that loads again would otherwise take a half-written passage away.
  it("waits for the list of blocks, then keeps the story up whatever the list does", async () => {
    const api = stubApi();
    api.queue(
      "story",
      jsonResponse(
        200,
        storyView({ participants: [ME, OTHER], holderId: ME, lastWriterId: OTHER }),
      ),
    );
    const { rerender } = renderPage(<Story />, fakeBlocks({ vouchesFor: () => false }));
    await vi.waitFor(() => {
      expect(api.urls("story")).toHaveLength(1);
    });
    await act(async () => Promise.resolve());

    expect(screen.getByText("Opening the story…")).toBeInTheDocument();

    rerender(inTheme(<Story />, fakeBlocks()));
    expect(screen.getByRole("region", { name: "The story so far" })).toBeInTheDocument();

    rerender(inTheme(<Story />, fakeBlocks({ status: "loading", vouchesFor: () => false })));
    expect(screen.getByRole("region", { name: "The story so far" })).toBeInTheDocument();
  });

  // Pins that a writer alone in their story is not made to wait for a list that can hide nothing.
  it("opens a story with only the reader's own passages before the list has loaded", async () => {
    const api = stubApi();
    api.queue("story", jsonResponse(200, view));
    renderPage(<Story />, fakeBlocks({ status: "loading", vouchesFor: () => false }));

    expect(await screen.findByText("Once upon a time.")).toBeInTheDocument();
  });

  // Pins the way back for a writer who left: the old name and story are offered, a failed
  // rejoin leaves a message and a button that still works, and rejoining opens the board. The
  // second address checks that a full story offers a new one in its place. Without it a writer who left would
  // be stuck on a blank page, or could press on a full story forever.
  it("offers a writer who left their old name, then shows the story once they rejoin", async () => {
    const api = stubApi();
    const rejoining = inFlight();
    const rejoiningAgain = inFlight();
    api.queue("story", jsonResponse(403, LEFT_STORY));
    api.queue("rejoin", rejoining.response, rejoiningAgain.response);
    api.queue("story", jsonResponse(200, view));
    api.queue("story", jsonResponse(403, { ...LEFT_STORY, openingAuthorId: undefined }));
    api.queue("rejoin", jsonResponse(409, { error: "story_full" }));
    const { rerender } = renderPage(<Story />);
    const user = userEvent.setup();

    expect(await screen.findByRole("heading", { name: "You left this story" })).toBeInTheDocument();
    expect(screen.getByText("“The bell rang once.”")).toBeInTheDocument();
    expect(
      screen.getByText(/If you rejoin, you take the last place in the turn order\.$/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Your stories" })).toHaveAttribute("href", "/");

    // A blocked opening author keeps the opening out of the page; blocks.test.ts has the variants.
    const blocked = fakeBlocks({ blocked: [{ id: "b1", blockedUserId: "u2" }] });
    rerender(inTheme(<Story />, blocked));
    expect(screen.queryByText("“The bell rang once.”")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: hiddenLabels.opening("blocked") })).toBeInTheDocument();

    // A list that failed to load hides the opening too, and offers to load it again.
    const tryAgain = vi.fn<() => void>();
    rerender(inTheme(<Story />, fakeBlocks({ status: "failed", tryAgain })));
    expect(screen.getByRole("img", { name: hiddenLabels.opening("blocksUnknown") })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(tryAgain).toHaveBeenCalledOnce();
    // Only the words change: an error beside "Trying…" would read as a retry that failed, and a region
    // that appears with its words in it may not be announced.
    const failure = screen.getByText(/^Couldn’t load who/);
    expect(failure).toHaveAttribute("role", "alert");
    const statuses = screen.getAllByRole("status");
    rerender(inTheme(<Story />, fakeBlocks({ status: "failed", retrying: true })));
    expect(screen.getByRole("button", { name: "Trying…" })).toHaveAttribute("aria-busy", "true");
    expect(statuses).toContain(screen.getByText("Loading blocked users…"));
    expect(failure).toBeInTheDocument();
    expect(failure).toHaveTextContent(/^$/);
    rerender(inTheme(<Story />, fakeBlocks({ status: "loading" })));
    expect(screen.getByRole("status", { name: "Loading the opening" })).toHaveTextContent("…");
    expect(screen.queryByText("“The bell rang once.”")).not.toBeInTheDocument();
    rerender(inTheme(<Story />, blocked));

    // Held in flight: the button says so, and a second press sends nothing (see the count below).
    await user.click(screen.getByRole("button", { name: "Rejoin as Ana" }));
    const busy = await screen.findByRole("button", { name: "Rejoining…" });
    expect(busy).toHaveAttribute("aria-busy", "true");
    await user.click(busy);

    // The turn moved on: the message says the story changed, and the writer can try again.
    rejoining.finish(jsonResponse(409, { error: "stale_turn" }));
    expect(await screen.findByText(/The story just changed/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rejoin as Ana" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Rejoin as Ana" }));
    expect(await screen.findByRole("button", { name: "Rejoining…" })).toBeInTheDocument();
    expect(screen.queryByText(/The story just changed/)).not.toBeInTheDocument();
    rejoiningAgain.finish(noContentResponse());

    expect(await screen.findByRole("region", { name: "The story so far" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "You left this story" })).not.toBeInTheDocument();
    expect(api.sent("rejoin")).toEqual([
      { url: "/api/stories/abc12/rejoin", body: "{}" },
      { url: "/api/stories/abc12/rejoin", body: "{}" },
    ]);

    // Another story the writer left, which is full, from a Worker that does not name the opening's
    // author. Nobody can say the user has not blocked them, so the opening stays hidden.
    params["storyId"] = "def34";
    rerender(inTheme(<Story />));
    expect(
      await screen.findByRole("img", {
        name: "Opening passage, hidden because its author isn’t known",
      }),
    ).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Rejoin as Ana" }));

    expect(
      await screen.findByText("This story is full (50 writers), so you can’t rejoin it."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rejoin as Ana" })).not.toBeInTheDocument();
    expect(screen.queryByText(/If you rejoin/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start a story" })).toHaveAttribute(
      "href",
      "/new-story",
    );
  });

  // Pins that a rejoin that worked says so when the story cannot be loaded after it: the page would
  // otherwise look as it did before the press.
  it.each<[string, (reload: ReturnType<typeof inFlight>) => void]>([
    [
      "a server that fails",
      (reload) => {
        reload.finish(jsonResponse(503, { error: "internal_error" }));
      },
    ],
    [
      "no connection",
      (reload) => {
        reload.fail(new TypeError("Failed to fetch"));
      },
    ],
  ])("says the story couldn’t load after a rejoin, with %s", async (_failure, loseStory) => {
    const api = stubApi();
    api.queue("story", jsonResponse(403, LEFT_STORY));
    api.queue("rejoin", noContentResponse());
    renderPage(<Story />);
    const user = userEvent.setup();

    const rejoin = await screen.findByRole("button", { name: "Rejoin as Ana" });
    const retry = inFlight();
    const reload = inFlight();
    api.queue("story", reload.response, retry.response);
    await user.click(rejoin);
    loseStory(reload);

    const notice = "Couldn’t load the story. Try again.";
    expect(await screen.findByText(notice)).toHaveAttribute("role", "alert");
    expect(screen.queryByRole("button", { name: "Rejoin as Ana" })).not.toBeInTheDocument();
    expect(screen.queryByText(/If you rejoin/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    const busy = await screen.findByRole("button", { name: "Trying…" });
    expect(busy).toHaveAttribute("aria-busy", "true");

    retry.finish(jsonResponse(503, { error: "internal_error" }));
    expect(await screen.findByText(notice)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("region", { name: "The story so far" })).toBeInTheDocument();
    expect(api.sent("rejoin")).toHaveLength(1);
  });
});

describe("Story, for a writer whose session has ended", () => {
  beforeEach(() => {
    push.mockClear();
  });

  // Pins that a writer in the middle of a passage learns what happened, that their words are safe, and
  // how to come back. The join form in its place would make them a second person in the story.
  it("says they are signed out and that their words are kept, and offers a sign-in that returns", async () => {
    drafts.save(ME, { text: "She ran.", startsParagraph: false, sentAfter: null });
    const api = stubApi();
    api.queue("story", jsonResponse(200, view));
    renderPage(<Story />);
    expect(await screen.findByRole("region", { name: "The story so far" })).toBeInTheDocument();

    const signedIn = {
      isLoaded: true,
      isSignedIn: true,
      getToken: () => Promise.resolve("jwt"),
    };
    setSessionSource(signedIn);
    api.queue("story", jsonResponse(403, NOT_PARTICIPANT));
    act(() => {
      setSessionSource({ ...signedIn, isSignedIn: false });
    });

    expect(await screen.findByRole("heading", { name: "You’ve been signed out" })).toHaveFocus();
    expect(screen.queryByRole("heading", { name: "Join this story" })).not.toBeInTheDocument();
    expect(screen.getByText("What you wrote is kept on this device.")).toBeInTheDocument();
    expect(screen.queryByText("She ran.")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Your stories" })).toHaveAttribute("href", "/");

    // "Sign out" in another tab clears the drafts just after the session ends.
    act(() => {
      drafts.clearAll();
    });
    expect(screen.queryByText("What you wrote is kept on this device.")).not.toBeInTheDocument();

    expect(storyAfterSignIn.read()).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "Sign in" }));
    expect(storyAfterSignIn.read()).toBe("abc12");
    expect(push).toHaveBeenCalledExactlyOnceWith("/sign-in?from=story");
    expect(clerk.removeSessions).not.toHaveBeenCalled();
  });

  it("promises no kept words when the only draft is someone else's, and shows no error yet", async () => {
    drafts.save(OTHER, { text: "She ran.", startsParagraph: false, sentAfter: null });
    const api = stubApi();
    api.queue("story", jsonResponse(200, view), jsonResponse(403, NOT_PARTICIPANT));
    renderPage(<Story />);
    expect(await screen.findByRole("region", { name: "The story so far" })).toBeInTheDocument();
    const signedIn = { isLoaded: true, isSignedIn: true, getToken: () => Promise.resolve("jwt") };
    setSessionSource(signedIn);

    act(() => {
      setSessionSource({ ...signedIn, isSignedIn: false });
    });

    await screen.findByRole("heading", { name: "You’ve been signed out" });
    expect(screen.queryByText("What you wrote is kept on this device.")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  // Pins that a later sign-in from the home page does not go to a story opened long before.
  it.each([
    { kept: "abc12", left: "" },
    { kept: "def34", left: "def34" },
  ])(
    "forgets a story kept for a sign-in once that story is open: $kept",
    async ({ kept, left }) => {
      storyAfterSignIn.keep(kept);
      stubApi().queue("story", jsonResponse(200, view));

      renderPage(<Story />);

      expect(await screen.findByRole("region", { name: "The story so far" })).toBeInTheDocument();
      expect(storyAfterSignIn.read()).toBe(left);
    },
  );

  // Pins that the forms in the story's place lead there too. Their own message has nothing to press.
  it.each([
    {
      form: "rejoin",
      first: LEFT_STORY,
      route: "rejoin",
      button: "Rejoin as Ana",
      once: /^Any passages/,
    },
    {
      form: "join",
      first: NOT_PARTICIPANT,
      route: "join",
      button: "Agree and join",
      once: /^You’ll join as/,
    },
  ] as const)("asks for a sign-in when the server refuses a $form", async (asked) => {
    const api = stubApi();
    api.queue("story", jsonResponse(403, asked.first), jsonResponse(401, REFUSED_SESSION));
    api.queue("me", jsonResponse(200, { displayName: "Ana" }));
    api.queue(asked.route, jsonResponse(401, REFUSED_SESSION));
    renderPage(<Story />);
    expect(await screen.findByText(asked.once)).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("button", { name: asked.button }));

    expect(
      await screen.findByRole("heading", { name: "You’ve been signed out" }),
    ).toBeInTheDocument();
  });

  // Pins the way out when Clerk still holds a session the server refuses: the sign-in page would take
  // that session for a finished sign-in and come straight back here.
  it("ends a session the server refuses before it asks for a sign-in", async () => {
    setSignedIn(true);
    vi.mocked(clerk.removeSessions).mockRejectedValueOnce(new Error("offline"));
    const api = stubApi();
    api.queue("story", jsonResponse(401, REFUSED_SESSION));
    renderPage(<Story />);
    const user = userEvent.setup();
    const signIn = await screen.findByRole("button", { name: "Sign in" });
    expect(screen.queryByText("What you wrote is kept on this device.")).not.toBeInTheDocument();

    await user.click(signIn);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t reach the sign-in service. Try again.",
    );
    expect(push).not.toHaveBeenCalled();

    await user.click(signIn);
    await vi.waitFor(() => {
      expect(push).toHaveBeenCalledExactlyOnceWith("/sign-in?from=story");
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(clerk.removeSessions).toHaveBeenCalledTimes(2);
  });
});

type Route = "story" | "passage" | "me" | "join" | "rejoin";
type Reply = Response | Promise<Response>;

/**
 * Stubs `fetch` for the calls the page makes. Each route answers its queued replies in order,
 * then a default: the joined writer's story, a user with no name, and an error for a join or
 * rejoin nobody queued.
 */
describe("a draft whose passage was added while its reply was lost", () => {
  it("is gone once the story that holds the passage has loaded", async () => {
    const api = stubApi();
    drafts.save(ME, { text: "She ran.", startsParagraph: false, sentAfter: "c1" });
    const added = view.passages.map((passage) => ({ ...passage, id: "c2", text: "She ran." }));
    api.queue("story", jsonResponse(200, { ...view, passages: [...view.passages, ...added] }));

    renderPage(<Story />);

    expect(await screen.findByRole("region", { name: "The story so far" })).toBeInTheDocument();
    expect(drafts.read(ME).text).toBe("");
  });
});

// Pins the whole of a send whose reload fails, as a writer sees it: their words move from the field into
// the story and stay there, and the page does not offer them the turn again.
describe("a passage that was added when the story can't be loaded again", () => {
  it("is in the story, with the turn passed on", async () => {
    const api = stubApi();
    const myTurn = storyView({ participants: [ME, OTHER], holderId: ME, lastWriterId: OTHER });
    api.queue("story", jsonResponse(200, myTurn), jsonResponse(500, { error: "internal_error" }));
    api.queue("passage", jsonResponse(201, { passageId: "c2" }));
    renderPage(<Story />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Write your passage" }));
    await user.type(screen.getByLabelText("Your passage"), "The gate creaked");

    await user.click(screen.getByRole("button", { name: "Add to the story" }));

    expect(await screen.findByText(/Couldn’t refresh the story\./)).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "The story so far" })).getByText(
        /The gate creaked/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Your passage")).not.toBeInTheDocument();
    expect(screen.queryByText("It’s your turn")).not.toBeInTheDocument();
  });
});

// Pins that a draft does not outlive leaving the story when this page never had the reply to the leave:
// it was lost, or the writer left on another device. Rejoining would bring the words back.
describe("a page shown where the story was", () => {
  it.each([
    {
      page: "an address that is no story ID",
      storyId: "nowhere",
      reply: null,
      says: "Nothing here",
    },
    {
      page: "a missing story",
      storyId: "abc12",
      reply: jsonResponse(404, { error: "not_found" }),
      says: "No story here",
    },
    {
      page: "a story to join",
      storyId: "abc12",
      reply: jsonResponse(403, NOT_PARTICIPANT),
      says: "Join this story",
    },
    {
      page: "a story whose reader is signed out",
      storyId: "abc12",
      reply: jsonResponse(401, REFUSED_SESSION),
      says: "You’ve been signed out",
    },
    {
      page: "a story to rejoin",
      storyId: "abc12",
      reply: jsonResponse(403, LEFT_STORY),
      says: "You left this story",
    },
  ])("leads back to the reader's stories from $page", async ({ storyId, reply, says }) => {
    params["storyId"] = storyId;
    const api = stubApi();
    if (reply !== null) {
      api.queue("story", reply);
    }

    renderPage(<Story />);

    expect(await screen.findByRole("heading", { name: says })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Your stories" })).toHaveAttribute("href", "/");
  });
});

// Two people who share a device may be in the same story, and only one of them has left it.
describe("a draft in a story the reader has left", () => {
  const draft = { text: "She ran.", startsParagraph: false, sentAfter: null };

  it.each([
    { title: "goes, and another writer's stays", reply: LEFT_STORY, left: "" },
    {
      title: "stays when an older Worker does not say who left",
      reply: { ...LEFT_STORY, participantId: undefined },
      left: draft.text,
    },
  ])("$title", async ({ reply, left }) => {
    const api = stubApi();
    drafts.save(ME, draft);
    drafts.save(OTHER, draft);
    api.queue("story", jsonResponse(403, reply));

    renderPage(<Story />);

    expect(await screen.findByRole("heading", { name: "You left this story" })).toBeInTheDocument();
    expect(drafts.read(ME).text).toBe(left);
    expect(drafts.read(OTHER)).toEqual(draft);
  });
});

function stubApi() {
  const queued: { [route in Route]: Reply[] } = {
    story: [],
    passage: [],
    me: [],
    join: [],
    rejoin: [],
  };
  const sent: { route: Route; url: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    const route = routeOf(url);
    sent.push({ route, url, body: init?.body });

    return Promise.resolve(queued[route].shift() ?? defaultReply(route));
  });

  return {
    queue: (route: Route, ...replies: Reply[]) => {
      queued[route].push(...replies);
    },
    sent: (route: Route) =>
      sent.filter((request) => request.route === route).map(({ url, body }) => ({ url, body })),
    urls: (route: Route) =>
      sent.filter((request) => request.route === route).map((request) => request.url),
  };
}

function routeOf(url: string): Route {
  if (url === "/api/users/me") {
    return "me";
  }
  if (url.endsWith("/passages")) {
    return "passage";
  }
  if (url.endsWith("/participants")) {
    return "join";
  }

  if (url.endsWith("/rejoin")) {
    return "rejoin";
  }
  if (/^\/api\/stories\/[^/]+$/.test(url)) {
    return "story";
  }

  throw new Error(`No reply is stubbed for ${url}.`);
}

function defaultReply(route: Route): Response {
  if (route === "join" || route === "rejoin" || route === "passage") {
    throw new Error(`A ${route} nobody queued reached the server.`);
  }

  return route === "me" ? jsonResponse(200, { displayName: null }) : jsonResponse(200, view);
}
