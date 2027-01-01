import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { EARLY_PRESS_MS } from "../../client/hooks/useIgnoreEarlyPress";
import { TERMS_CHANGED } from "../../client/platform/platformTermsChanged";
import { drafts } from "../../client/services/drafts";
import { openingDraft } from "../../client/services/openingDraft";
import { keptName } from "../../client/services/ownName";
import {
  ME,
  OTHER,
  jsonResponse,
  noContentResponse,
  storyView,
} from "../../client/testing/testFixtures";
import { clerk, resetClerk } from "../testing/clerkStub";
import { params, refocus, replace } from "../testing/routerStub";
import { NewStory } from "../screens/NewStory";
import { Story } from "../screens/Story";
import { letEarlyPressesPass, renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("@clerk/expo", async () => (await import("../testing/clerkStub")).clerkModule);
vi.mock("../../client/services/lastReadPassage", () => ({
  lastReadPassage: { reach: () => undefined },
}));
const live = vi.hoisted(() => ({ refetch: (): void => {} }));
vi.mock("../../client/services/storyLive", () => ({
  startStoryLive: (_storyId: string, _turnEndsAt: number, page: { refetch: () => void }) => {
    live.refetch = page.refetch;

    return { setTurnEnd: () => undefined, stop: () => undefined };
  },
}));

const applyUpdate = vi.hoisted(() => vi.fn<() => Promise<void>>());
vi.mock("../../client/platform/platformUpdateRequired", () => ({
  useUpdateRequired: () => ({ updateReady: true, applyUpdate, openStore: undefined }),
}));

vi.setConfig({ testTimeout: 15_000 });

const ACCEPT = "/api/users/me/legal-document-acceptances";
const MISSING = { error: "legal_document_acceptance_missing" };
const NOT_PARTICIPANT = {
  error: "not_participant",
  opening: "The bell rang once.",
  openingAuthorId: "u2",
  writerNames: ["Ada"],
};
const LEFT = {
  error: "left_story",
  participantId: ME,
  displayName: "Ana",
  opening: "The bell rang once.",
  openingAuthorId: "u2",
};
const NEEDS_COPYRIGHT = {
  ...LEFT,
  missingLegalDocumentAcceptances: [
    { legalDocumentId: "copyright-terms/equal-shares", version: 1 },
  ],
};
const myTurn = storyView({ participants: [ME, OTHER], holderId: ME, lastWriterId: OTHER });

beforeEach(() => {
  resetClerk();
  window.localStorage.clear();
  window.sessionStorage.clear();
  replace.mockClear();
  keptName.drop();
  drafts.clearAll();
  applyUpdate.mockReset().mockReturnValue(new Promise(() => undefined));
  params["storyId"] = "abc12";
  setViewport(390, 844);
});

afterEach(() => {
  setViewport(0, 0);
  vi.unstubAllGlobals();
});

/** Answers each path from its queue, and records the writes. An acceptance is recorded by default. */
function stubApi(replies: { [path: string]: Response[] }) {
  const writes: { path: string; body: string }[] = [];
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
    const body = init?.body;
    if (typeof body === "string") {
      writes.push({ path, body });
    }
    const queued = replies[path]?.shift();
    if (queued !== undefined) {
      return Promise.resolve(queued);
    }

    return Promise.resolve(
      path === ACCEPT
        ? jsonResponse(201, { legalDocumentAcceptanceId: "a1" })
        : jsonResponse(200, { displayName: "Ana" }),
    );
  });

  return { writes, bodies: (path: string) => writes.filter((write) => write.path === path) };
}

// A live update can change the story long after a press.
const update = () =>
  act(async () => {
    live.refetch();
    await Promise.resolve();
  });

const termsHeading = () => screen.queryByRole("heading", { name: "Terms of service" });
const press = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
  const button = await screen.findByRole("button", { name });
  // A reader takes longer than the moment in which the terms page ignores a press.
  letEarlyPressesPass();
  await user.click(button);
};

describe("a write refused for the terms of service", () => {
  const PARTICIPANTS = "/api/stories/abc12/participants";

  it("shows the terms, sends nothing on Back and sends again after agreeing", async () => {
    const api = stubApi({
      "/api/stories/abc12": [jsonResponse(403, NOT_PARTICIPANT), jsonResponse(200, myTurn)],
      [PARTICIPANTS]: [
        jsonResponse(403, MISSING),
        jsonResponse(403, MISSING),
        jsonResponse(201, { participantId: ME }),
      ],
    });
    renderPage(<Story />);
    const user = userEvent.setup();

    await press(user, "Agree and join");
    const heading = await screen.findByRole("heading", { name: "Terms of service" });
    expect(heading).toHaveFocus();
    expect(document.body).toHaveTextContent(
      "Before you join, you need to agree to the terms of service.",
    );
    // The page under the terms can't be reached, and "Back" goes under the button on a phone.
    expect(screen.getByText("Agree and join").closest("[inert]")).not.toBeNull();
    expect(backHolder()).not.toHaveStyle({ flexDirection: "row" });
    expect(screen.getByRole("link", { name: "terms of service" })).toHaveAttribute(
      "href",
      "/legal/terms-of-service",
    );
    expect(screen.getByRole("link", { name: "terms of service" })).toHaveAttribute(
      "target",
      "_blank",
    );

    // On a phone "Back" sits centred under the button.
    expect(screen.getByRole("button", { name: "Back" })).toHaveStyle({ alignSelf: "center" });
    await press(user, "Back");
    expect(termsHeading()).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Agree and join" })).toHaveFocus();
    expect(screen.getByText("Agree and join").closest("[inert]")).toBeNull();
    expect(api.writes.map(({ path }) => path)).toEqual([PARTICIPANTS]);

    await press(user, "Agree and join");
    await press(user, "Agree and continue");

    expect(await screen.findByRole("region", { name: "The story so far" })).toBeInTheDocument();
    expect(api.writes.map(({ path }) => path)).toEqual([
      PARTICIPANTS,
      PARTICIPANTS,
      ACCEPT,
      PARTICIPANTS,
    ]);
  });

  // Pins that the second press of a double click, which lands on a page just drawn, neither agrees
  // nor goes back, and that the button works and doesn't read as off. Without it a double click
  // agrees, or closes the page it opened.
  it("ignores a press in the first moment of the terms page", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
    const api = stubApi({
      "/api/stories/abc12": [jsonResponse(403, NOT_PARTICIPANT), jsonResponse(200, myTurn)],
      [PARTICIPANTS]: [jsonResponse(403, MISSING), jsonResponse(201, { participantId: ME })],
    });
    renderPage(<Story />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Agree and join" }));
    const agree = await screen.findByRole("button", { name: "Agree and continue" });

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(termsHeading()).toBeInTheDocument();
    await user.click(agree);
    clock.mockReturnValue(1000 + EARLY_PRESS_MS - 1);
    agree.focus();
    await user.keyboard("{Enter}");
    expect(api.bodies(ACCEPT)).toHaveLength(0);
    expect(agree).toBeEnabled();
    expect(agree).not.toHaveAttribute("aria-disabled", "true");

    clock.mockReturnValue(1000 + EARLY_PRESS_MS);
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("region", { name: "The story so far" })).toBeInTheDocument();
    expect(api.bodies(ACCEPT)).toHaveLength(1);
    clock.mockRestore();
  });

  it("says why an agreement did not go through, and lets it be sent again", async () => {
    const api = stubApi({
      "/api/stories": [jsonResponse(403, MISSING), jsonResponse(201, { storyId: "abc12" })],
      [ACCEPT]: [
        jsonResponse(500, { error: "internal_error" }),
        jsonResponse(201, { legalDocumentAcceptanceId: "a1" }),
      ],
    });
    renderPage(<NewStory />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "Opening" }), "It began.");
    await press(user, "Agree and start");
    await screen.findByRole("heading", { name: "Terms of service" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await press(user, "Agree and continue");
    expect(await screen.findByRole("alert")).not.toHaveTextContent(/^$/);
    await press(user, "Agree and continue");

    await vi.waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/abc12");
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(api.bodies(ACCEPT)).toHaveLength(2);
  });

  it("offers a reload in place of the button when refused again after agreeing", async () => {
    const api = stubApi({
      "/api/stories/abc12": [jsonResponse(403, NOT_PARTICIPANT)],
      [PARTICIPANTS]: [jsonResponse(403, MISSING), jsonResponse(403, MISSING)],
    });
    renderPage(<Story />);
    const user = userEvent.setup();

    await press(user, "Agree and join");
    await press(user, "Agree and continue");

    expect(await screen.findByRole("alert")).toHaveTextContent(TERMS_CHANGED);
    expect(screen.queryByRole("button", { name: "Agree and join" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "copyright terms" })).not.toBeInTheDocument();
    expect(termsHeading()).not.toBeInTheDocument();
    expect(api.bodies(PARTICIPANTS)).toHaveLength(2);

    await press(user, "Reload");
    expect(applyUpdate).toHaveBeenCalledOnce();
  });

  // Pins that a second refusal is not asked about again: the build is behind the terms, and nothing
  // it sends will be taken.
  it("offers a reload, and sends no more, when a new story is refused again after agreeing", async () => {
    const api = stubApi({
      "/api/stories": [jsonResponse(403, MISSING), jsonResponse(403, MISSING)],
    });
    renderPage(<NewStory />);
    const user = userEvent.setup();
    const opening = screen.getByRole("textbox", { name: "Opening" });
    await user.type(opening, "It began.");
    await press(user, "Agree and start");
    await press(user, "Agree and continue");

    expect(await screen.findByRole("button", { name: "Reload" })).toBeInTheDocument();
    expect(termsHeading()).not.toBeInTheDocument();
    await user.type(opening, "{Meta>}{Enter}{/Meta}");
    expect(api.bodies("/api/stories")).toHaveLength(2);
  });

  it("offers a reload when the acceptance is refused, on both pages", async () => {
    stubApi({
      "/api/stories": [jsonResponse(403, MISSING)],
      [ACCEPT]: [jsonResponse(400, { error: "bad_request" })],
    });
    renderPage(<NewStory />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "Opening" }), "It began.");
    await press(user, "Agree and start");
    await press(user, "Agree and continue");

    // The page underneath offers it too, unseen until "Back".
    expect(await screen.findAllByRole("button", { name: "Reload" })).toHaveLength(2);
    expect(screen.getAllByRole("alert")[0]).toHaveTextContent(TERMS_CHANGED);
    expect(screen.queryByRole("button", { name: "Agree and continue" })).not.toBeInTheDocument();
    expect(backHolder()).not.toHaveStyle({ flexDirection: "row" });

    await press(user, "Back");
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Agree and start" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "copyright terms" })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Opening" })).toHaveValue("It began.");
  });

  it("offers the way back beside the reload on a wide screen", async () => {
    setViewport(1280, 900);
    stubApi({
      "/api/stories/abc12": [jsonResponse(403, NOT_PARTICIPANT)],
      [PARTICIPANTS]: [jsonResponse(403, MISSING)],
      [ACCEPT]: [jsonResponse(400, { error: "bad_request" })],
    });
    renderPage(<Story />);
    const user = userEvent.setup();
    expect(await screen.findByRole("link", { name: "copyright terms" })).toBeInTheDocument();
    await press(user, "Agree and join");
    await press(user, "Agree and continue");

    expect(await screen.findAllByRole("button", { name: "Reload" })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Back" })).not.toHaveStyle({ alignSelf: "center" });
    expect(backHolder()).toHaveStyle({ flexDirection: "row" });
    await press(user, "Back");
    expect(termsHeading()).not.toBeInTheDocument();
  });

  it("takes the passage's button for a reload when refused again", async () => {
    const PASSAGES = "/api/stories/abc12/passages";
    const api = stubApi({
      "/api/stories/abc12": [jsonResponse(200, myTurn)],
      [PASSAGES]: [jsonResponse(403, MISSING), jsonResponse(403, MISSING)],
    });
    renderPage(<Story />);
    const user = userEvent.setup();
    await press(user, "Write your passage");
    await user.type(screen.getByRole("textbox", { name: "Your passage" }), "A door.");
    await press(user, "Add to the story");
    await press(user, "Agree and continue");

    await vi.waitFor(() => {
      expect(api.bodies(PASSAGES)).toHaveLength(2);
    });
    await press(user, "Not added yet. Back to your passage");

    expect(await screen.findByRole("button", { name: "Reload" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(TERMS_CHANGED);
    expect(screen.queryByRole("button", { name: "Add to the story" })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Your passage" })).toHaveValue("A door.");
  });

  it("keeps a new story's opening, and starts it after agreeing", async () => {
    const api = stubApi({
      "/api/stories": [jsonResponse(403, MISSING), jsonResponse(201, { storyId: "abc12" })],
    });
    renderPage(<NewStory />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "Opening" }), "It began.");

    await press(user, "Agree and start");
    expect(await screen.findByRole("heading", { name: "Terms of service" })).toBeInTheDocument();
    expect(openingDraft.read(clerk.userId ?? null)).toBe("It began.");
    expect(document.body).toHaveTextContent("Before your story starts,");
    expect(document.body).toHaveTextContent("Your opening is kept.");
    await press(user, "Agree and continue");

    await vi.waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/abc12");
    });
    expect(api.bodies("/api/stories")).toHaveLength(2);
  });

  it("keeps a passage, and adds it after agreeing", async () => {
    const PASSAGES = "/api/stories/abc12/passages";
    const api = stubApi({
      "/api/stories/abc12": [jsonResponse(200, myTurn), jsonResponse(200, myTurn)],
      [PASSAGES]: [jsonResponse(403, MISSING), jsonResponse(201, { passageId: "new" })],
    });
    renderPage(<Story />);
    const user = userEvent.setup();
    await press(user, "Write your passage");
    const field = screen.getByRole("textbox", { name: "Your passage" });
    await user.type(field, "Then the door opened.");

    await press(user, "Add to the story");
    expect(await screen.findByRole("heading", { name: "Terms of service" })).toBeInTheDocument();
    expect(field).toHaveValue("Then the door opened.");
    expect(document.body).toHaveTextContent(
      "Before your passage is added, you need to agree to the terms of service.",
    );
    expect(document.body).toHaveTextContent("It’s kept, and is added when you agree.");
    await press(user, "Agree and continue");

    expect(termsHeading()).not.toBeInTheDocument();
    await vi.waitFor(() => {
      expect(api.bodies(PASSAGES)).toHaveLength(2);
    });
    expect(api.bodies(PASSAGES)[1]?.body).toContain("Then the door opened.");
  });
});

describe("while the acceptance is on its way", () => {
  const PASSAGES = "/api/stories/abc12/passages";
  /** Gets a passage to the terms page and presses "Agree and continue", with the reply held. */
  async function agreeToAdd(reloads: Response[]) {
    const reply = Promise.withResolvers<Response>();
    const api = stubApi({
      "/api/stories/abc12": [jsonResponse(200, myTurn), ...reloads],
      [PASSAGES]: [jsonResponse(403, MISSING), jsonResponse(201, { passageId: "new" })],
    });
    const rest = globalThis.fetch;
    vi.stubGlobal("fetch", (path: string, init?: RequestInit) =>
      path === ACCEPT ? reply.promise : rest(path, init),
    );
    const page = renderPage(<Story />);
    const user = userEvent.setup();
    await press(user, "Write your passage");
    await user.type(screen.getByRole("textbox", { name: "Your passage" }), "A door.");
    await press(user, "Add to the story");
    await press(user, "Agree and continue");
    const answer = () =>
      act(async () => {
        reply.resolve(jsonResponse(201, { legalDocumentAcceptanceId: "a1" }));
        await reply.promise;
      });

    return { api, answer, page };
  }

  it.each([
    {
      name: "sends the passage to the turn as it is now",
      next: storyView({ participants: [ME, OTHER], holderId: ME, lastWriterId: OTHER, version: 9 }),
      sent: [3, 9],
    },
    {
      name: "sends nothing, and keeps the words, once the turn has passed",
      next: storyView({ participants: [ME, OTHER], holderId: OTHER, lastWriterId: ME, version: 9 }),
      sent: [3],
    },
  ])("$name", async ({ next, sent }) => {
    const { api, answer } = await agreeToAdd([jsonResponse(200, next)]);
    expect(screen.getByRole("button", { name: "Agreeing…" })).toHaveAttribute("aria-busy", "true");
    await update();

    await answer();

    await vi.waitFor(() => {
      expect(api.bodies(PASSAGES).map(({ body }) => turnVersionOf(body))).toEqual(sent);
    });
  });

  it.each([
    {
      name: "the page is left and come back to",
      leave: () => {
        refocus();
      },
    },
    {
      name: "the page is gone",
      leave: (unmount: () => void) => {
        unmount();
      },
    },
  ])("sends nothing once $name", async ({ leave }) => {
    const { api, answer, page } = await agreeToAdd([]);

    act(() => {
      leave(page.unmount);
    });
    await answer();

    expect(api.bodies(PASSAGES)).toHaveLength(1);
    expect(termsHeading()).not.toBeInTheDocument();
  });
});

describe("rejoining", () => {
  const REJOIN = "/api/stories/abc12/rejoin";

  it("shows the copyright terms, and accepts them, when the story lacks them", async () => {
    const api = stubApi({
      "/api/stories/abc12": [jsonResponse(403, NEEDS_COPYRIGHT), jsonResponse(200, myTurn)],
      [REJOIN]: [noContentResponse()],
    });
    renderPage(<Story />);
    const user = userEvent.setup();

    await press(user, "Agree and rejoin as Ana");

    expect(api.bodies(REJOIN)[0]?.body).toBe(JSON.stringify({ copyrightTermsVersion: 1 }));
  });

  it("does not accept copyright terms that appeared under the terms page", async () => {
    const api = stubApi({
      "/api/stories/abc12": [jsonResponse(403, LEFT), jsonResponse(403, NEEDS_COPYRIGHT)],
      [REJOIN]: [jsonResponse(403, MISSING)],
    });
    renderPage(<Story />);
    const user = userEvent.setup();

    await press(user, "Rejoin as Ana");
    await screen.findByRole("heading", { name: "Terms of service" });
    expect(document.body).toHaveTextContent(
      "Before you rejoin, you need to agree to the terms of service.",
    );
    await press(user, "Agree and continue");

    expect(
      await screen.findByRole("button", { name: "Agree and rejoin as Ana" }),
    ).toBeInTheDocument();
    expect(termsHeading()).not.toBeInTheDocument();
    expect(api.bodies(REJOIN).map(({ body }) => body)).toEqual(["{}"]);
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        "Agree to the copyright terms to rejoin.",
      );
    });
  });

  it("asks for the terms, then reloads to show the copyright terms the page had not", async () => {
    const api = stubApi({
      "/api/stories/abc12": [
        jsonResponse(403, LEFT),
        jsonResponse(403, LEFT),
        jsonResponse(403, NEEDS_COPYRIGHT),
      ],
      [REJOIN]: [jsonResponse(403, MISSING), jsonResponse(403, MISSING)],
    });
    renderPage(<Story />);
    const user = userEvent.setup();

    await press(user, "Rejoin as Ana");
    await press(user, "Agree and continue");

    expect(
      await screen.findByRole("button", { name: "Agree and rejoin as Ana" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await act(() => Promise.resolve());
    expect(api.bodies(REJOIN).map(({ body }) => body)).toEqual(["{}", "{}"]);
  });
});

/** What lays "Back" out, past the wrapper that only carries its theme. */
function backHolder(): HTMLElement | null | undefined {
  return screen.getByRole("button", { name: "Back" }).parentElement?.parentElement;
}

function turnVersionOf(body: string): unknown {
  return z.object({ turnVersion: z.number() }).parse(JSON.parse(body)).turnVersion;
}
