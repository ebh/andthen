import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ME, OTHER, jsonResponse, storyView } from "../../client/testing/testFixtures";
import { setSignedIn } from "../testing/clerkStub";
import { params } from "../testing/routerStub";
import { renderPage } from "../testing/testRender";
import { NewStory } from "./NewStory";
import { Story } from "./Story";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("@clerk/expo", async () => (await import("../testing/clerkStub")).clerkModule);
vi.mock("../../client/services/storyLive", () => ({
  startStoryLive: () => ({ setTurnEnd: () => undefined, stop: () => undefined }),
}));

vi.setConfig({ testTimeout: 15_000 });

beforeEach(() => {
  params["storyId"] = "abc12";
});

afterEach(() => {
  vi.unstubAllGlobals();
  setSignedIn(false);
  window.localStorage.clear();
});

const LEFT = {
  error: "left_story",
  displayName: "Ana",
  opening: "The bell rang once.",
  openingAuthorId: "u2",
};
const SUSPENDED = { ...LEFT, suspended: true };
const REFUSED =
  "You’re suspended for breaking the terms of service, so you can’t write in any story. If you think that’s a mistake, email support@andthen.page.";
const STAYS = "Any passages you added stay in it under your name, unless they were removed.";

/** A sentence that holds a link is more than one element. */
function paragraphSaying(text: string): HTMLElement {
  return screen.getByText(
    (_content, element) => element?.tagName === "P" && element.textContent === text,
  );
}

function supportLink(): HTMLElement {
  return screen.getByRole("link", { name: "support@andthen.page" });
}

function answers(...responses: Response[]) {
  // Anything asked for beyond these finds no connection.
  const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline"));
  for (const response of responses) {
    fetchMock.mockResolvedValueOnce(response);
  }
  vi.stubGlobal("fetch", fetchMock);
}

describe("Story, for a suspended person", () => {
  it("says why they can’t come back to a story, with no way to rejoin", async () => {
    answers(jsonResponse(403, SUSPENDED));
    renderPage(<Story />);

    expect(
      await screen.findByRole("heading", { name: "You’re no longer in this story" }),
    ).toBeInTheDocument();
    expect(paragraphSaying(REFUSED)).toBeVisible();
    expect(supportLink()).toHaveAttribute("href", "mailto:support@andthen.page");
    expect(screen.getByRole("link", { name: "terms of service" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    // The reason comes first, so that it is not read as being about the passage.
    const text = document.body.textContent;
    expect(text.indexOf(REFUSED)).toBeLessThan(text.indexOf("The bell rang once."));
    expect(text.indexOf("The bell rang once.")).toBeLessThan(text.indexOf(STAYS));
  });

  // Pins the page loaded before the suspension: the refusal reloads it, and it then says so once.
  it("takes the rejoin button away once a rejoin is refused", async () => {
    answers(
      jsonResponse(403, LEFT),
      jsonResponse(403, { error: "user_suspended" }),
      jsonResponse(403, SUSPENDED),
    );
    renderPage(<Story />);

    await userEvent.setup().click(await screen.findByRole("button", { name: "Rejoin as Ana" }));

    expect(
      await screen.findByRole("heading", { name: "You’re no longer in this story" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(REFUSED);
    expect(screen.queryByRole("button", { name: /ejoin/ })).not.toBeInTheDocument();
    // The button that was pressed has gone.
    expect(screen.getByRole("heading", { name: "You’re no longer in this story" })).toHaveFocus();
  });

  it("offers no rejoin once one is refused, though the page can’t be loaded again", async () => {
    answers(jsonResponse(403, LEFT), jsonResponse(403, { error: "user_suspended" }));
    renderPage(<Story />);

    await userEvent.setup().click(await screen.findByRole("button", { name: "Rejoin as Ana" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(REFUSED);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Start a story" })).not.toBeInTheDocument();
  });

  // Pins the way a story that is open says so, when the suspension arrives with a reload.
  it("takes the place of the story that was open, and takes focus", async () => {
    const view = storyView({ participants: [ME, OTHER], holderId: ME, lastWriterId: OTHER });
    answers(
      jsonResponse(200, view),
      jsonResponse(403, { error: "user_suspended" }),
      jsonResponse(403, { ...SUSPENDED, participantId: view.me }),
    );
    renderPage(<Story />);
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("Your passage"), "Then it rained.");
    await act(async () => {
      await user.click(screen.getByRole("button", { name: "Add to the story" }));
    });

    expect(
      await screen.findByRole("heading", { name: "You’re no longer in this story" }),
    ).toHaveFocus();
    // What was written is not lost to a change the writer did not make.
    expect(screen.getByText("Then it rained.")).toBeVisible();
  });

  it("says why they can’t join one, with the address as a link", async () => {
    setSignedIn(true);
    answers(
      jsonResponse(403, {
        error: "not_participant",
        writerNames: ["Sam"],
        opening: "Once.",
        openingAuthorId: "u2",
      }),
      jsonResponse(200, { displayName: "Ana" }),
      jsonResponse(403, { error: "user_suspended" }),
    );
    renderPage(<Story />);
    const join = await screen.findByRole("button", { name: "Agree and join" });
    await screen.findByText("Ana");

    await userEvent.setup().click(join);

    expect(await screen.findByRole("alert")).toHaveTextContent(REFUSED);
    expect(supportLink()).toHaveAttribute("href", "mailto:support@andthen.page");
    expect(screen.getByRole("heading", { name: "You can’t join this story" })).toHaveFocus();
    expect(paragraphSaying("Once.")).toBeVisible();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
    expect(screen.queryByText("Ana")).not.toBeInTheDocument();
  });

  it("keeps what was written when a start is refused, with no button to try again", async () => {
    setSignedIn(true);
    answers(
      jsonResponse(200, { displayName: "Ana" }),
      jsonResponse(403, { error: "user_suspended" }),
    );
    renderPage(<NewStory />);
    const user = userEvent.setup();
    const opening = screen.getByRole("textbox", { name: "Opening" });
    await user.type(opening, "It began.");

    await user.click(await screen.findByRole("button", { name: "Agree and start" }));
    // The button that was pressed has gone, and the notice says why.
    expect(await screen.findByRole("alert")).toHaveFocus();
    await user.type(opening, " Again.");
    await user.keyboard("{Meta>}{Enter}{/Meta}");

    expect(screen.getByRole("alert")).toHaveTextContent(REFUSED);
    expect(opening).toHaveValue("It began. Again.");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "copyright terms" })).not.toBeInTheDocument();
  });
});
