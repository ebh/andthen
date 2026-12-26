import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ME,
  OTHER,
  THIRD,
  jsonResponse,
  passageBy,
  storyView,
} from "../../client/testing/testFixtures";
import { isolated } from "../../client/logic/turnSummary";
import { announcement } from "../../client/platform/platformAnnounce";
import type { StoryView } from "../../shared/api";
import { inTheme, renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { StoryBoard } from "./StoryBoard";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/lastReadPassage", () => ({
  lastReadPassage: { reach: () => undefined },
}));

const fontScale = vi.hoisted(() => ({ current: 1 }));
vi.mock("../../client/hooks/useFontScale", () => ({ useFontScale: () => fontScale.current }));

vi.setConfig({ testTimeout: 15_000 });

beforeEach(() => {
  setViewport(0, 0);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  setViewport(0, 0);
  fontScale.current = 1;
});

const view: StoryView = {
  ...storyView({ participants: [ME, OTHER, THIRD], holderId: OTHER, lastWriterId: ME }),
  passages: [
    passageBy(OTHER, "c1", "The lamp went out."),
    passageBy(THIRD, "c2", "Nobody moved."),
    passageBy(ME, "c3", "I opened the door."),
  ],
};
const removed: StoryView = {
  ...view,
  passages: view.passages.map((passage) =>
    passage.id === "c1" ? { ...passage, text: "", removed: true } : passage,
  ),
};

const REASONS = [
  "Hate, harassment or threats",
  "Sexual content",
  "Promotes violence, self-harm or terrorism",
  "Copies someone else’s work",
  "Something else that breaks the rules",
];
const NOT_SENT = "Couldn’t send your report. Check your connection and try again.";
const GONE = "This passage was removed, so there’s nothing to report.";
const CHOOSE = "Choose a passage to report it or block its writer.";
const INTRO = `Choosing a reason sends your report. ${isolated("Sam")} isn’t told.`;

function board(shown: StoryView, refetch: () => void) {
  return (
    <StoryBoard
      onAnsweredLate={() => undefined}
      storyId="abc12"
      view={shown}
      refreshFailed={false}
      refetch={refetch}
    />
  );
}

function show(refetch = vi.fn<() => void>(), shown = view) {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  const { rerender } = renderPage(board(shown, refetch));
  const user = userEvent.setup();

  return {
    user,
    fetchMock,
    refetch,
    reload: (next: StoryView) => {
      rerender(inTheme(board(next, refetch)));
    },
  };
}

/** A request the test answers itself. */
function inFlight(fetchMock: ReturnType<typeof show>["fetchMock"]) {
  const { promise, resolve } = Promise.withResolvers<Response>();
  fetchMock.mockReturnValueOnce(promise);

  return async (response: Response) => {
    await act(async () => {
      resolve(response);
      await promise;
    });
  };
}

async function openReport(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByText("The lamp went out."));
  await user.click(screen.getByRole("button", { name: "More for Sam" }));
  await user.click(await screen.findByRole("menuitem", { name: "Report" }));

  return screen.findByRole("dialog");
}

function reasons(dialog: HTMLElement): HTMLElement[] {
  return REASONS.map((name) => within(dialog).getByRole("button", { name }));
}

/** The part of the panel that scrolls under its heading. */
function scrolled(dialog: HTMLElement): HTMLElement {
  let area = within(dialog).getByRole("button", { name: "Sexual content" }).parentElement;
  while (area !== null && area.style.overflowY !== "auto") {
    area = area.parentElement;
  }
  if (area === null) {
    throw new Error("The reasons are in nothing that scrolls.");
  }

  return area;
}

/** The message is on screen and in the region that reads it out. */
function said(text: string): HTMLElement[] {
  return screen.queryAllByText(text);
}

/** The list beside the story has a "Close" of its own. */
function closeReportButton(): HTMLElement {
  const row = screen.getByRole("heading", { name: "Report this passage" }).parentElement;
  if (row === null) {
    throw new Error("The heading has no row.");
  }

  return within(row).getByRole("button", { name: "Close" });
}

// The region that reads a message out has its words too, so it is left out.
function shownMessages(): HTMLElement[] {
  return said("Report sent.").filter((node) => node.getAttribute("role") !== "status");
}

describe("Reporting a passage", () => {
  it("sends the reason chosen, once, and says it went", async () => {
    const { user, fetchMock } = show();
    const answer = inFlight(fetchMock);
    const dialog = await openReport(user);
    expect(within(dialog).getByRole("heading", { name: "Report this passage" })).toBeVisible();
    expect(within(dialog).getByText(INTRO)).toBeVisible();
    // Room for the failure is kept from the start, so that no reason moves when it comes.
    expect(within(dialog).getByText(NOT_SENT)).toHaveAttribute("aria-hidden", "true");

    await user.click(within(dialog).getByRole("button", { name: "Sexual content" }));
    const sending = within(dialog).getByRole("button", { name: "Sending…" });
    expect(sending).toHaveAttribute("aria-busy", "true");
    // The reason keeps its room, so that a list scrolled to its end doesn't move.
    expect(within(sending).getByText("Sexual content")).toHaveAttribute("aria-hidden", "true");
    expect(
      within(dialog).getByRole("button", { name: "Copies someone else’s work" }),
    ).toBeDisabled();
    await user.click(sending);
    await answer(jsonResponse(201, { reportId: "r1" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(said("Report sent.")).not.toHaveLength(0);
    expect(announcement.getSnapshot()).toContain("Report sent.");
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      [
        "/api/stories/abc12/reports",
        "POST",
        JSON.stringify({ passageId: "c1", reason: "sexual_content" }),
      ],
    ]);
    // Back to what opened it.
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "More for Sam" })).toHaveFocus();
    });
  });

  it("shows one message when the next report is opened while it is still up", async () => {
    const { user, fetchMock } = show();
    fetchMock.mockResolvedValueOnce(jsonResponse(201, { reportId: "r1" }));
    await openReport(user);
    await user.click(screen.getByRole("button", { name: "Sexual content" }));
    await waitFor(() => {
      expect(shownMessages()).toHaveLength(1);
    });

    // The passage is still picked, with its actions up.
    await user.click(screen.getByRole("button", { name: "More for Sam" }));
    await user.click(await screen.findByRole("menuitem", { name: "Report" }));
    await screen.findByRole("dialog");

    expect(shownMessages()).toHaveLength(1);
  });

  it("keeps the reasons after a failure, so it can be tried again", async () => {
    const { user, fetchMock } = show();
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: "internal_error" }));
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { reportId: "r1" }));
    const dialog = await openReport(user);
    const choose = () => user.click(within(dialog).getByRole("button", { name: "Sexual content" }));

    await choose();

    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent(NOT_SENT);
    // Above what scrolls, so it is in view from any place in the list.
    expect(scrolled(dialog)).not.toContainElement(alert);
    expect(within(dialog).getByText(INTRO)).toHaveAttribute("aria-hidden", "true");
    expect(reasons(dialog)).toHaveLength(REASONS.length);

    // A shorter message must not give up the room, or the reasons would move.
    await choose();
    expect(
      await within(dialog).findByText("Couldn’t send your report. Try again."),
    ).toHaveAttribute("role", "alert");
    expect(within(dialog).getByText(NOT_SENT)).toHaveAttribute("aria-hidden", "true");

    await choose();
    await waitFor(() => {
      expect(said("Report sent.")).not.toHaveLength(0);
    });
  });

  // Pins the largest text, where a message held above the list would leave the reasons no room.
  it("keeps the message in the list at a large text size, and announces a failure", async () => {
    fontScale.current = 2;
    const { user, fetchMock } = show();
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    const dialog = await openReport(user);
    expect(scrolled(dialog)).toContainElement(within(dialog).getByText(INTRO));

    await user.click(within(dialog).getByRole("button", { name: "Sexual content" }));

    expect(scrolled(dialog)).toContainElement(await within(dialog).findByRole("alert"));
    expect(announcement.getSnapshot()).toContain(NOT_SENT);
  });

  it("says the passage has gone when the server no longer has it, and reloads", async () => {
    const { user, fetchMock, refetch, reload } = show();
    fetchMock.mockResolvedValueOnce(jsonResponse(404, { error: "not_found" }));
    const dialog = await openReport(user);

    await user.click(within(dialog).getByRole("button", { name: "Sexual content" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(GONE);
    expect(refetch).toHaveBeenCalledOnce();
    reload(removed);
    expect(within(dialog).getByRole("alert")).toHaveTextContent(GONE);
    // The reason that was pressed has gone, and focus would go with it.
    expect(within(dialog).getByRole("heading", { name: "Report this passage" })).toHaveFocus();
    expect(
      within(dialog).queryByRole("button", { name: "Sexual content" }),
    ).not.toBeInTheDocument();
  });

  it("closes with Escape, sending nothing", async () => {
    const { user, fetchMock } = show();
    await openReport(user);

    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "More for Sam" })).toHaveFocus();
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // Pins the late answer: it must not close what has been opened since, and its news still arrives.
  it.each([
    { title: "that went", status: 201, body: { reportId: "r1" }, says: "Report sent." },
    {
      title: "that failed",
      status: 500,
      body: { error: "internal_error" },
      says: "Couldn’t send your report. Try again.",
    },
  ])("says so about one $title after its panel was closed", async ({ status, body, says }) => {
    const { user, fetchMock } = show();
    const answer = inFlight(fetchMock);
    const dialog = await openReport(user);
    await user.click(within(dialog).getByRole("button", { name: "Sexual content" }));
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: /Story details$/ }));

    await answer(jsonResponse(status, body));

    await waitFor(() => {
      expect(said(says)).not.toHaveLength(0);
    });
    expect(screen.getByRole("heading", { name: "The story" })).toBeInTheDocument();
  });

  it("is not offered for the reader’s own passage, or for one that was removed", async () => {
    const { user, reload } = show();

    await user.click(screen.getByText("I opened the door."));
    const own = screen.getByRole("group", { name: "Who wrote this" });
    expect(within(own).queryByRole("button", { name: /^More for/ })).not.toBeInTheDocument();

    reload(removed);
    await user.click(screen.getByRole("button", { name: /Story details$/ }));
    await user.click(await screen.findByRole("button", { name: "Who wrote what" }));
    await user.click(await screen.findByRole("button", { name: /This passage was removed\./ }));
    await user.click(screen.getByRole("button", { name: "More for Sam" }));

    expect(await screen.findByRole("menuitem", { name: "Block Sam" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Report" })).not.toBeInTheDocument();
  });

  // Pins the way in, which a list of passages does not show by itself.
  it("says how to report or block from the list of who wrote what", async () => {
    const { user } = show();

    await user.click(screen.getByRole("button", { name: /Story details$/ }));
    await user.click(await screen.findByRole("button", { name: "Who wrote what" }));

    expect(await screen.findByText(CHOOSE)).toBeVisible();
    // The reader's own passages have neither.
    await user.click(screen.getByRole("button", { name: "You" }));
    expect(screen.queryByText(CHOOSE)).not.toBeInTheDocument();
  });

  it("is offered beside a desk’s passages, and beside the list of who wrote what", async () => {
    setViewport(1440, 900);
    const { user } = show();

    await user.click(screen.getByRole("button", { name: "Sam, passage 1" }));
    await user.click(screen.getByRole("button", { name: "Report" }));
    // A panel over a wide page is a `Modal`, which is a dialog only once it has faded in.
    await screen.findByRole("heading", { name: "Report this passage" });
    await user.click(closeReportButton());
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Report" })).toHaveFocus();
    });

    await user.click(screen.getByRole("button", { name: "Who wrote what" }));
    const list = await screen.findByRole("region", { name: "Who wrote what" });
    // Beside the story the names in the margin have the actions.
    expect(screen.queryByText(CHOOSE)).not.toBeInTheDocument();
    await user.click(within(list).getByRole("button", { name: /Nobody moved\./ }));
    await user.click(within(list).getByRole("button", { name: "Report" }));
    await screen.findByRole("heading", { name: "Report this passage" });
    // The list stays beside the story behind it.
    expect(
      screen.getByRole("region", { name: "Who wrote what", hidden: true }),
    ).toBeInTheDocument();
    await user.click(closeReportButton());

    await waitFor(() => {
      expect(within(list).getByRole("button", { name: "Report" })).toHaveFocus();
    });
  });
});

const myTurn = storyView({ participants: [ME, OTHER, THIRD], holderId: ME, lastWriterId: OTHER });

async function suggested() {
  const shown = show(undefined, myTurn);
  shown.fetchMock.mockResolvedValueOnce(
    jsonResponse(200, { suggestions: ["A bell.", "A knock.", "A door."] }),
  );
  await shown.user.click(screen.getByLabelText("Your passage"));
  await shown.user.click(screen.getByRole("button", { name: "Suggest" }));
  await screen.findByRole("button", { name: "A bell." });

  return shown;
}

const button = (name: string) => screen.getByRole("button", { name });
const stepHeading = () => screen.queryByRole("heading", { name: "Report this suggestion" });
/** The suggestions still offered, by the buttons that pick them. */
const offered = () =>
  ["A bell.", "A knock.", "A door."].filter(
    (name) => screen.queryByRole("button", { name }) !== null,
  );
const pickingLine = () => screen.getByText(/to start your passage/);

describe("Reporting a suggestion", () => {
  it("takes two taps in the list’s own place, and takes the suggestion off it", async () => {
    const { user, fetchMock, refetch } = await suggested();

    await user.click(button("Report suggestion 2"));
    await waitFor(() => {
      expect(stepHeading()).toHaveFocus();
    });
    expect(screen.getByText("A knock.")).toBeVisible();
    expect(screen.getByText("Choosing a reason sends your report.")).toBeVisible();
    // The longest failure here: its room is kept too.
    expect(screen.getByText(/all the reports of suggestions/)).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    expect(offered()).toEqual([]);
    expect(announcement.getSnapshot()).not.toContain("Report sent.");

    await user.click(button("Back to suggestions"));
    expect(button("Report suggestion 2")).toHaveFocus();
    expect(offered()).toHaveLength(3);
    expect(fetchMock).toHaveBeenCalledOnce();

    await user.click(button("Report suggestion 2"));
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    await user.click(button("Sexual content"));
    expect(await screen.findByRole("alert")).toHaveTextContent(NOT_SENT);
    // Above what scrolls, so it is in view from any reason.
    expect(scrolled(screen.getByRole("dialog"))).not.toContainElement(screen.getByRole("alert"));
    // A browser reads the alert itself, so a second copy would be read twice.
    expect(announcement.getSnapshot()).not.toContain(NOT_SENT);
    fetchMock.mockResolvedValueOnce(jsonResponse(429, { error: "too_many_reports" }));
    await user.click(button("Sexual content"));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("all the reports of suggestions");
    });
    expect(refetch).not.toHaveBeenCalled();
    // Left from another tab: the page has to be fetched again to say so.
    fetchMock.mockResolvedValueOnce(
      jsonResponse(403, {
        error: "left_story",
        displayName: "Alex",
        opening: "The lamp went out.",
      }),
    );
    await user.click(button("Sexual content"));
    await waitFor(() => {
      expect(refetch).toHaveBeenCalledOnce();
    });

    const answer = inFlight(fetchMock);
    await user.click(button("Sexual content"));
    expect(button("Sending…")).toHaveAttribute("aria-busy", "true");
    await user.click(button("Sending…"));
    await answer(jsonResponse(201, { reportId: "r1" }));

    await waitFor(() => {
      expect(offered()).toEqual(["A bell.", "A door."]);
    });
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(fetchMock.mock.lastCall?.[1]?.body).toBe(
      JSON.stringify({ suggestionText: "A knock.", reason: "sexual_content" }),
    );
    expect(stepHeading()).not.toBeInTheDocument();
    expect(said("Report sent.")).not.toHaveLength(0);
    expect(announcement.getSnapshot()).toContain("Report sent.");
    await waitFor(() => {
      expect(pickingLine()).toHaveFocus();
    });
  });

  it("keeps the message with the reasons at a large text size", async () => {
    fontScale.current = 2;
    const { user, fetchMock } = await suggested();
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    await user.click(button("Report suggestion 1"));

    await user.click(button("Sexual content"));

    expect(scrolled(screen.getByRole("dialog"))).toContainElement(await screen.findByRole("alert"));
  });

  it("says when none is left, and offers to ask again", async () => {
    const { user, fetchMock } = await suggested();
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(201, { reportId: "r1" })));

    const reportFirst = async (left: number) => {
      await user.click(button("Report suggestion 1"));
      await user.click(button("Copies someone else’s work"));
      await waitFor(() => {
        expect(offered()).toHaveLength(left);
        expect(stepHeading()).not.toBeInTheDocument();
      });
    };
    await reportFirst(2);
    await reportFirst(1);
    await reportFirst(0);

    await waitFor(() => {
      expect(screen.getByText("No suggestions left.")).toHaveFocus();
    });
    fetchMock.mockImplementation(() =>
      Promise.resolve(jsonResponse(200, { suggestions: ["A bell."] })),
    );
    await user.click(button("Try again"));
    expect(await screen.findByRole("button", { name: "A bell." })).toBeInTheDocument();
  });

  // Pins the late answer: its news still arrives, and a suggestion that was reported still goes.
  it.each([
    { title: "that went", status: 201, body: { reportId: "r1" }, says: "Report sent.", left: 2 },
    {
      title: "that failed",
      status: 500,
      body: { error: "internal_error" },
      says: "Couldn’t send your report. Try again.",
      left: 3,
    },
  ])("says so about one $title after going back", async ({ status, body, says, left }) => {
    const { user, fetchMock } = await suggested();
    const answer = inFlight(fetchMock);
    await user.click(button("Report suggestion 1"));
    await user.click(button("Sexual content"));
    await user.click(button("Back to suggestions"));

    await answer(jsonResponse(status, body));

    await waitFor(() => {
      expect(said(says)).not.toHaveLength(0);
    });
    expect(offered()).toHaveLength(left);
  });

  // Pins that a late answer finds the report by what it is about, after the list has been left.
  it("keeps its place in the list, and closes a step opened again, when an answer is late", async () => {
    const { user, fetchMock } = await suggested();
    const first = inFlight(fetchMock);
    await user.click(button("Report suggestion 1"));
    await user.click(button("Sexual content"));
    await user.click(button("Back to suggestions"));
    await user.click(button("Report suggestion 2"));

    await first(jsonResponse(201, { reportId: "r1" }));
    expect(stepHeading()).toBeInTheDocument();
    await user.click(button("Back to suggestions"));
    // "A knock." has moved up to first.
    expect(button("Report suggestion 1")).toHaveFocus();

    const second = inFlight(fetchMock);
    await user.click(button("Report suggestion 1"));
    await user.click(button("Sexual content"));
    await user.click(button("Back to suggestions"));
    await user.click(button("Report suggestion 1"));

    await second(jsonResponse(201, { reportId: "r2" }));

    await waitFor(() => {
      expect(stepHeading()).not.toBeInTheDocument();
    });
    expect(offered()).toEqual(["A door."]);
    await waitFor(() => {
      expect(pickingLine()).toHaveFocus();
    });
  });

  // Pins that an answer never takes the cursor from someone writing beside a desk's list.
  it("leaves focus in the field when the answer comes while writing", async () => {
    setViewport(1440, 900);
    const { user, fetchMock } = await suggested();
    const answer = inFlight(fetchMock);
    await user.click(button("Report suggestion 1"));
    await user.click(button("Sexual content"));
    await user.click(screen.getByLabelText("Your passage"));

    await answer(jsonResponse(201, { reportId: "r1" }));

    await waitFor(() => {
      expect(stepHeading()).not.toBeInTheDocument();
    });
    expect(screen.getByLabelText("Your passage")).toHaveFocus();
  });

  // Pins both ways the step can go by itself: a failure must still be told, and asking again must
  // start from the list.
  it.each(["closed", "gone with the turn"])(
    "says that one failed after the suggestions were %s",
    async (way) => {
      const { user, fetchMock, reload } = await suggested();
      const answer = inFlight(fetchMock);
      await user.click(button("Report suggestion 1"));
      await user.click(button("Sexual content"));
      if (way === "closed") {
        await user.click(button("Close suggestions"));
      } else {
        reload(view);
      }

      await answer(jsonResponse(500, { error: "internal_error" }));

      await waitFor(() => {
        expect(said("Couldn’t send your report. Try again.")).not.toHaveLength(0);
      });
      expect(stepHeading()).not.toBeInTheDocument();
      reload({ ...myTurn, turn: { ...myTurn.turn, version: myTurn.turn.version + 1 } });
      fetchMock.mockResolvedValueOnce(jsonResponse(200, { suggestions: ["A bell."] }));
      await user.click(screen.getByLabelText("Your passage"));
      await user.click(button("Suggest"));
      expect(await screen.findByRole("button", { name: "A bell." })).toBeInTheDocument();
      expect(stepHeading()).not.toBeInTheDocument();
    },
  );

  // Pins that a window made wider or narrower keeps the open report, which has a place in each.
  it("keeps the report open when the window changes between a phone’s and a desk’s width", async () => {
    const { user } = await suggested();
    await user.click(button("Report suggestion 2"));

    act(() => {
      setViewport(1440, 900);
    });
    await waitFor(() => {
      expect(stepHeading()).toHaveFocus();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("A knock.")).toBeVisible();

    act(() => {
      setViewport(390, 844);
    });
    expect(await screen.findByRole("dialog")).toContainElement(stepHeading());
    expect(screen.getByText("A knock.")).toBeVisible();
  });

  it("goes back to a desk’s list with Escape, before Escape closes it", async () => {
    setViewport(1440, 900);
    const { user } = await suggested();
    await user.click(button("Report suggestion 3"));

    await user.keyboard("{Escape}");

    expect(stepHeading()).not.toBeInTheDocument();
    expect(button("Report suggestion 3")).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "A bell." })).not.toBeInTheDocument();
  });
});
