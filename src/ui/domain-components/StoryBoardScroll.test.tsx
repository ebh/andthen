import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ME,
  OTHER,
  THIRD,
  jsonResponse,
  noContentResponse,
  passageBy,
  storyView,
  userIdOf,
} from "../../client/testing/testFixtures";
import { announcement } from "../../client/platform/platformAnnounce";
import type { StoryView } from "../../shared/api";
import { fakeBlocks, inTheme, renderPage, answerableQuestion } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { StoryBoard } from "./StoryBoard";

const layout = await vi.hoisted(async () =>
  (await import("../testing/testScreen")).installLayout(),
);
const reach = vi.hoisted(() => vi.fn<(storyId: string, passageId: string) => void>());

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/lastReadPassage", () => ({ lastReadPassage: { reach } }));

vi.setConfig({ testTimeout: 20_000 });

interface Box {
  top: number;
  height: number;
  width?: number;
}

const VIEWPORT = 600;
const CONTENT = 2000;
const END = CONTENT - VIEWPORT;
const BAR = 64;
const LANDS_AT = VIEWPORT * 0.35;

/** Where each passage's line is drawn, down the story. */
const lines = new Map<string, number>();

beforeEach(() => {
  setViewport(390, 844);
  layout.scrolls.length = 0;
  lines.clear();
  ["c1", "c2", "c3", "c4"].forEach((id, index) => lines.set(id, 100 + index * 400));
  Object.defineProperty(Element.prototype, "getClientRects", {
    value(this: Element) {
      const top = lines.get(this.id.replace("piece-", ""));

      return top === undefined ? [] : [{ top, bottom: top }];
    },
    configurable: true,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  reach.mockClear();
  setViewport(0, 0);
});

const passages = [
  passageBy(OTHER, "c1", "The lamp went out."),
  passageBy(THIRD, "c2", "Nobody moved."),
  passageBy(OTHER, "c3", "Then a knock."),
  passageBy(THIRD, "c4", "The door opened."),
];
const theirTurn: StoryView = {
  ...storyView({ participants: [ME, OTHER, THIRD], holderId: OTHER, lastWriterId: THIRD }),
  passages,
};
const myTurn: StoryView = {
  ...storyView({ participants: [ME, OTHER, THIRD], holderId: ME, lastWriterId: THIRD }),
  passages,
};
const postman = passageBy(OTHER, "c5", "It was the postman.");

describe("where the story page opens", () => {
  // Pins that a returning reader lands on the mark for what is new, and that what they then see
  // is saved as read, going forward only.
  it("opens at the new passages, and saves how far the reader gets", async () => {
    const page = await open({ ...theirTurn, lastReadPassageId: "c1" }, { placeMark: 1000 });

    expect(layout.scrolls).toEqual([1000 + BAR - VIEWPORT * 0.26]);
    await page.userScrolls(1000);
    expect(reach).toHaveBeenLastCalledWith("abc12", "c4", ["c1", "c2", "c3", "c4"]);
    const saved = reach.mock.calls.length;
    await page.userScrolls(100);
    expect(reach).toHaveBeenCalledTimes(saved);
  });

  it("opens a story already read at its end", async () => {
    await open({ ...theirTurn, lastReadPassageId: "c4" });

    expect(layout.scrolls).toEqual([END]);
  });
});

describe("a passage arriving while the reader is elsewhere", () => {
  // Pins that reading is never interrupted: the page stays put, says who wrote, and goes there
  // only when asked.
  it("offers it, says so, and goes there on request", async () => {
    const page = await open(theirTurn);
    await page.userScrolls(0);
    const before = layout.scrolls.length;

    await page.show({ ...theirTurn, passages: [...passages, postman] }, CONTENT + 100);
    lines.set("c5", 1700);

    expect(announcement.getSnapshot()).toBe("Sam added a passage");
    expect(layout.scrolls).toHaveLength(before);
    await userEvent.setup().click(screen.getByRole("button", { name: "Sam added a passage" }));
    expect(layout.scrolls.slice(before)).toEqual([lineTop("c5") + BAR - LANDS_AT]);
    expect(screen.queryByRole("button", { name: "Sam added a passage" })).not.toBeInTheDocument();
  });

  it("offers it until the reader has scrolled to it", async () => {
    const page = await open(theirTurn);
    await page.userScrolls(0);
    lines.set("c5", 1700);
    await page.show({ ...theirTurn, passages: [...passages, postman] }, CONTENT + 100);

    await page.userScrolls(300);
    expect(screen.getByRole("button", { name: "Sam added a passage" })).toBeInTheDocument();
    await page.userScrolls(1400);

    expect(screen.queryByRole("button", { name: "Sam added a passage" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "New since you were here" })).toBeInTheDocument();
  });

  // Pins that a reader at the end is carried along, told once, with the turn named.
  it("follows it for a reader at the end, naming whose turn it is", async () => {
    const page = await open(theirTurn);
    await page.userScrolls(END);

    await page.show({ ...myTurn, passages: [...passages, postman] }, CONTENT + 100);

    expect(layout.scrolls.at(-1)).toBe(END + 100);
    expect(announcement.getSnapshot()).toBe("Sam added a passage. It’s your turn.");
    expect(
      screen.queryByRole("heading", { name: "New since you were here" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /added a passage/ })).not.toBeInTheDocument();
  });

  // Pins the writer's own passage landing: it is spoken, focused and nothing stays picked.
  it("goes to the writer's own passage and puts focus after it", async () => {
    const page = await open(myTurn);
    await page.userScrolls(0);
    await userEvent.setup().click(screen.getByText("Nobody moved."));
    const mine = passageBy(ME, "c5", "I looked.");

    await page.show({ ...theirTurn, passages: [...passages, mine] }, CONTENT + 100);

    expect(announcement.getSnapshot()).toBe("Added. It’s Sam’s turn.");
    // Focus lands on the foot of the story, where the line under the new passage is.
    expect(document.activeElement).toHaveTextContent(/^Added\./);
    expect(screen.queryByRole("group", { name: "Who wrote this" })).not.toBeInTheDocument();
  });
});

describe("scrolling a phone", () => {
  // Pins that reading down clears the screen, and that a key press or writing brings it back.
  it("hides the bars on the way down and brings them back", async () => {
    const page = await open(myTurn);
    await page.userScrolls(0);
    expect(turnBar()).toBeInTheDocument();

    await page.userScrolls(300);
    expect(turnBar()).not.toBeInTheDocument();

    await page.userScrolls(200);
    expect(turnBar()).toBeInTheDocument();

    await page.userScrolls(500);
    fireEvent.keyDown(screen.getByText("Nobody moved."), { key: "Tab" });
    expect(turnBar()).toBeInTheDocument();
  });

  // Pins the one button that takes a writer to the field from anywhere, labelled by what is there.
  it("takes a writer back to their field, saying what waits there", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError("offline")));
    const page = await open(myTurn);
    const user = userEvent.setup();
    const field = screen.getByLabelText("Your passage");
    await page.placeElement(field.closest("div"), { top: 1500, height: 64 });
    await page.userScrolls(0);

    await user.click(screen.getByRole("button", { name: "Write your passage" }));
    expect(field).toHaveFocus();
    await act(() => layout.settle());
    // The caret's first line, clear of the foot of the screen with the room an empty draft keeps.
    expect(layout.scrolls.at(-1)).toBe(1500 + BAR + 32 + 56 - VIEWPORT);

    // Spaces alone are no passage to go back to.
    await user.type(field, "  ");
    act(() => {
      field.blur();
    });
    await page.userScrolls(0);
    expect(screen.getByRole("button", { name: "Write your passage" })).toBeInTheDocument();
    await user.clear(field);

    await user.type(field, "Half a line");
    act(() => {
      field.blur();
    });
    await page.userScrolls(0);
    await user.click(screen.getByRole("button", { name: "Back to your passage" }));
    expect(field).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Add to the story" }));
    await screen.findByText(/^Couldn’t add your passage\./);
    act(() => {
      field.blur();
    });
    await page.userScrolls(0);
    expect(
      screen.getByRole("button", { name: "Not added yet. Back to your passage" }),
    ).toBeInTheDocument();
  });

  it("goes to the end after a skip", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValueOnce(noContentResponse()));
    const page = await open(theirTurn);
    await page.userScrolls(0);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: /Story details$/ }));
    await user.click(screen.getByRole("button", { name: /^Skip/ }));
    await user.click(within(await answerableQuestion()).getByRole("button", { name: /^Skip/ }));

    await waitFor(() => {
      expect(layout.scrolls.at(-1)).toBe(END);
    });
  });

  it("goes to a row's passage, and back to the start", async () => {
    const page = await open({ ...theirTurn, lastReadPassageId: "c4" });
    await page.userScrolls(END);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: /Story details$/ }));
    await user.click(screen.getByRole("button", { name: "Who wrote what" }));
    await user.click(screen.getByRole("button", { name: /Nobody moved\./ }));
    expect(layout.scrolls.at(-1)).toBe(lineTop("c2") + BAR - LANDS_AT);

    await page.userScrolls(END);
    await user.click(screen.getByRole("button", { name: /Story details$/ }));
    await user.click(screen.getByRole("button", { name: "Go to the start" }));
    expect(layout.scrolls.at(-1)).toBe(0);
  });

  // Pins that a blocked passage shown on request is hidden again once it has left the screen.
  it("hides a revealed passage again once it is scrolled away", async () => {
    const page = await open(theirTurn, {
      blocked: [{ id: "b1", blockedUserId: userIdOf(THIRD) }],
    });
    await page.userScrolls(0);
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: /Kim/ })[0] ?? document.body);
    await user.click(screen.getByText("Nobody moved."));
    expect(screen.getByRole("group", { name: "Who wrote this" })).toBeInTheDocument();

    await page.userScrolls(10);
    expect(screen.getByText("Nobody moved.")).toBeInTheDocument();

    await page.userScrolls(1400);
    expect(screen.queryByText("Nobody moved.")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Who wrote this" })).not.toBeInTheDocument();
  });

  // Pins that the page is moved only for words that go from above the reader. Hiding what is below
  // the screen moves nothing they can see.
  it("hides one scrolled off the bottom, and leaves the page where the reader put it", async () => {
    const page = await open(theirTurn, {
      blocked: [{ id: "b1", blockedUserId: userIdOf(THIRD) }],
    });
    const text = screen.getByRole("region", { name: "The story so far" }).parentElement;
    if (text === null) {
      throw new Error("The story has nothing round it");
    }
    text.getBoundingClientRect = () =>
      new DOMRect(0, 0, 0, screen.queryByText("The door opened.") === null ? 1600 : 1700);
    await page.userScrolls(1200);
    await userEvent
      .setup()
      .click(screen.getAllByRole("button", { name: /Kim/ })[1] ?? document.body);
    expect(screen.getByText("The door opened.")).toBeInTheDocument();
    const before = layout.scrolls.length;

    await page.userScrolls(0);

    expect(screen.queryByText("The door opened.")).not.toBeInTheDocument();
    expect(layout.scrolls.slice(before)).toEqual([]);
  });
});

describe("a desk's page", () => {
  // Pins the two ways a desk's rail moves the story: its button, and a wheel turned over it.
  it("goes to the start from the rail, and scrolls the story for a wheel over the rail", async () => {
    setViewport(1440, 900);
    const page = await open(theirTurn);
    await page.userScrolls(END);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Go to the start" }));
    expect(layout.scrolls.at(-1)).toBe(0);

    await page.userScrolls(100);
    // jsdom lays nothing out, and a story with no height is one hidden from the reader.
    Object.defineProperty(storyScroller(), "clientHeight", { value: VIEWPORT });
    const before = layout.scrolls.length;
    fireEvent.wheel(screen.getByRole("complementary", { name: "About this story" }), {
      deltaY: 120,
    });
    expect(layout.scrolls.slice(before)).toEqual([220]);
  });
});

// Pins that only the words scrolled away are hidden again, that words picked and still on screen
// stay picked, and that what is read holds its place when words above it go.
it("hides the one passage scrolled past, and holds the page where it was read", async () => {
  const page = await open(theirTurn, { blocked: [{ id: "b1", blockedUserId: userIdOf(THIRD) }] });
  const text = screen.getByRole("region", { name: "The story so far" }).parentElement;
  if (text === null) {
    throw new Error("The story has nothing round it");
  }
  text.getBoundingClientRect = () =>
    new DOMRect(0, 0, 0, screen.queryByText("Nobody moved.") === null ? 1600 : 1700);
  await page.userScrolls(600);
  const user = userEvent.setup();
  await user.click(screen.getAllByRole("button", { name: /Kim/ })[0] ?? document.body);
  await user.click(screen.getAllByRole("button", { name: /Kim/ })[0] ?? document.body);
  await user.click(screen.getByText("The door opened."));
  const before = layout.scrolls.length;

  await page.userScrolls(1200);

  expect(screen.queryByText("Nobody moved.")).not.toBeInTheDocument();
  expect(screen.getByText("The door opened.")).toBeInTheDocument();
  expect(screen.getByRole("group", { name: "Who wrote this" })).toBeInTheDocument();
  expect(layout.scrolls.slice(before)).toEqual([1100]);
});

// Pins that the page finds the line being typed by the whole word at the caret. A word that no longer
// fits moves down whole, and the line with the caret was then taken for the one above.
it("looks for the caret's line with the rest of its word", async () => {
  await open(myTurn);
  const user = userEvent.setup();
  const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Your passage" });
  await user.type(field, "Well, all of us.");

  await user.type(field, "abc", { initialSelectionStart: 6, initialSelectionEnd: 6 });

  expect(field).toHaveValue("Well, abcall of us.");
  // jsdom moves the caret without saying so.
  act(() => {
    document.dispatchEvent(new Event("selectionchange"));
  });
  expect(screen.getByText(/\u200B$/u).textContent).toBe("Well, abcall\u200B");
});

// Pins that a message lies over nothing a person has to press or read: it sits on whatever is at
// the bottom of the screen, and in a sheet it takes its own room.
describe("a short message", () => {
  it("sits above a phone's main button, and at the foot once that has gone", async () => {
    const page = await open(myTurn);
    await page.userScrolls(0);
    await page.placeElement(dockOf(writeButton()), { top: 826, height: 74 });
    await blockFromMenu(userEvent.setup());

    const message = placeOf(await screen.findByRole("button", { name: "Undo" }));
    expect(message).toHaveStyle({ bottom: "74px", left: "0px", right: "0px" });

    await page.userScrolls(300);

    expect(message).toHaveStyle({ bottom: "0px" });
  });

  it("sits above a desk's main button, in the story's part of the page", async () => {
    setViewport(1728, 900);
    const page = await open(myTurn);
    const tools = writeButton().closest("div")?.parentElement;
    await page.placeElement(tools, { top: 1500, height: 58 });
    await page.userScrolls(100);
    await page.placeElement(dockOf(writeButton()), { top: 826, height: 74 });
    await blockFromMargin(userEvent.setup());

    expect(placeOf(await screen.findByRole("button", { name: "Undo" }))).toHaveStyle({
      bottom: "74px",
      left: "436px",
      right: "164px",
    });
  });

  it("keeps clear of a list that lies over a narrow desk's page", async () => {
    setViewport(1100, 900);
    await open(theirTurn);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Who wrote what" }));
    await user.click(screen.getByRole("button", { name: "Kim" }));
    await user.click(screen.getByRole("button", { name: "Block Kim" }));

    expect(placeOf(await screen.findByRole("button", { name: "Undo" }))).toHaveStyle({
      left: "272px",
      right: "320px",
    });
  });

  it("takes its own room under a phone's sheet", async () => {
    await open(theirTurn);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /turn/ }));
    const sheet = screen.getByRole("dialog");
    await user.click(within(sheet).getByRole("button", { name: "Who wrote what" }));
    const list = screen.getByRole("dialog");
    await user.click(within(list).getByRole("button", { name: "Kim" }));
    await user.click(within(list).getByRole("button", { name: "Block Kim" }));

    const undo = await within(list).findByRole("button", { name: "Undo" });
    expect(placeOf(undo)).toBe(placeOf(within(list).getByRole("heading", { level: 2 })));
  });
});

// Pins that the button does not shrink under the pointer that has just pressed it.
it("keeps the width of the button that adds a passage while it is sent", async () => {
  setViewport(1440, 900);
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockReturnValueOnce(Promise.withResolvers<Response>().promise),
  );
  const page = await open(myTurn);
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Your passage"), "I looked.");
  const label = screen.getByText("Add to the story").parentElement;
  await page.placeElement(label, { top: 0, height: 20, width: 124 });

  await user.click(screen.getByRole("button", { name: "Add to the story" }));

  expect((await screen.findByText("Adding…")).parentElement).toHaveStyle({ minWidth: "124px" });
});

describe("a desk writer's suggestions", () => {
  it("brings the suggestions under the field into view", async () => {
    setViewport(1440, 900);
    const reply = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockReturnValueOnce(reply.promise));
    const page = await open(myTurn);
    const user = userEvent.setup();
    const field = screen.getByLabelText("Your passage");
    await page.placeElement(field.closest("div"), { top: 1500, height: 72 });
    await user.click(field);
    await user.click(screen.getByRole("button", { name: "Suggest" }));
    const heading = screen.getByRole("heading", { name: "Suggestions" });
    await page.placeElement(heading.closest("div")?.parentElement?.closest("div"), {
      top: 1700,
      height: 200,
    });

    reply.resolve(jsonResponse(200, { suggestions: ["One.", "Two.", "Three."] }));
    await screen.findByRole("button", { name: "One." });
    await act(() => layout.settle());

    // The end of the list, plus the room under it, sits at the foot of the screen.
    expect(layout.scrolls.at(-1)).toBe(1700 + 40 + 200 + 16 - VIEWPORT);
  });

  // Pins that the answer to a report moves the page only for someone who is not writing.
  it.each([
    { title: "moves to the list after a report", writing: false },
    { title: "stays put while writing", writing: true },
  ])("$title", async ({ writing }) => {
    setViewport(1440, 900);
    const answer = Promise.withResolvers<Response>();
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(200, { suggestions: ["One.", "Two.", "Three."] }))
        .mockReturnValueOnce(answer.promise),
    );
    const page = await open(myTurn);
    const user = userEvent.setup();
    const field = screen.getByLabelText("Your passage");
    await page.placeElement(field.closest("div"), { top: 1500, height: 72 });
    await user.click(field);
    await user.click(screen.getByRole("button", { name: "Suggest" }));
    const heading = screen.getByRole("heading", { name: "Suggestions" });
    await page.placeElement(heading.closest("div")?.parentElement?.closest("div"), {
      top: 1700,
      height: 200,
    });
    await user.click(await screen.findByRole("button", { name: "Report suggestion 1" }));
    await user.click(screen.getByRole("button", { name: "Sexual content" }));
    if (writing) {
      await user.click(field);
    }
    await act(() => layout.settle());
    await page.userScrolls(0);
    const before = layout.scrolls.length;

    answer.resolve(jsonResponse(201, { reportId: "r1" }));
    await screen.findByRole("button", { name: "Two." });
    // Longer than the page waits before it moves to the suggestions.
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    await act(() => layout.settle());

    expect(layout.scrolls.slice(before)).toEqual(writing ? [] : [1700 + 40 + 200 + 16 - VIEWPORT]);
  });
});

// Pins that a key pressed after a letter still scrolls the page, which otherwise goes back to the
// letter from a scroll that nobody asked for.
it.each([
  { title: "goes back to a letter just typed", keys: "s", returns: true },
  { title: "stays where a key pressed after a letter sent it", keys: "s{End}", returns: false },
])("$title", async ({ keys, returns }) => {
  const page = await open(myTurn);
  const field = screen.getByLabelText("Your passage");
  await page.placeElement(field.closest("div"), { top: 1500, height: 72 });
  await page.userScrolls(END);
  const user = userEvent.setup();
  await user.type(field, "I looked");
  await act(() => layout.settle());
  const before = layout.scrolls.length;

  await user.keyboard(keys);
  await page.browserScrolls(0);
  await act(() => new Promise((resolve) => setTimeout(resolve, 400)));

  expect(layout.scrolls.length > before).toBe(returns);
});

function storyScroller(): HTMLElement {
  let at: HTMLElement | null = screen.getByRole("region", { name: "The story so far" });
  while (at !== null && getComputedStyle(at).overflowY !== "auto") {
    at = at.parentElement;
  }
  if (at === null) {
    throw new Error("The story does not scroll");
  }

  return at;
}

function turnBar(): HTMLElement | null {
  return screen.queryByRole("button", { name: /Story details$/ });
}

function lineTop(passageId: string): number {
  // A phone line is 32px, and the rects below are its middle.
  return (lines.get(passageId) ?? 0) - 16;
}

interface Opening {
  placeMark?: number;
  blocked?: { id: string; blockedUserId: string }[];
}

async function open(view: StoryView, { placeMark, blocked = [] }: Opening = {}) {
  const board = (shown: StoryView) =>
    inTheme(
      <StoryBoard
        onAnsweredLate={() => undefined}
        storyId="abc12"
        view={shown}
        refreshFailed={false}
        refetch={() => undefined}
      />,
      fakeBlocks({ blocked }),
    );
  const { rerender } = renderPage(
    <StoryBoard
      onAnsweredLate={() => undefined}
      storyId="abc12"
      view={view}
      refreshFailed={false}
      refetch={() => undefined}
    />,
    fakeBlocks({ blocked }),
  );
  const scroller = [...document.querySelectorAll("div")].find(
    // A desk's rail scrolls too.
    (element) =>
      getComputedStyle(element).overflowY === "auto" &&
      element.contains(screen.getByRole("region", { name: "The story so far" })),
  );
  const content = scroller?.firstElementChild;
  if (scroller === undefined || content === null || content === undefined) {
    throw new Error("The page has nothing to scroll");
  }
  if (placeMark !== undefined) {
    const mark = screen.getByRole("heading", { name: "New since you were here" }).parentElement;
    if (mark !== null) {
      layout.place(mark, { top: placeMark, height: 20 });
    }
  }
  layout.place(scroller, { height: VIEWPORT });
  layout.place(content, { height: CONTENT });
  await act(() => layout.settle());

  const scroll = async (y: number) => {
    await act(async () => {
      fireEvent.scroll(scroller, { target: { scrollTop: y } });
      // The scroll view takes events a moment apart as one scroll.
      await new Promise((resolve) => {
        setTimeout(resolve, 130);
      });
    });
  };

  let seen = 0;

  return {
    /** A person moves the page, once it has arrived wherever it was sending itself. */
    async userScrolls(y: number) {
      const sentTo = layout.scrolls.at(-1);
      if (sentTo !== undefined && layout.scrolls.length > seen) {
        await scroll(sentTo);
      }
      seen = layout.scrolls.length;
      await scroll(y);
    },
    browserScrolls: scroll,
    async placeElement(element: Element | null | undefined, box: Box) {
      if (element === null || element === undefined) {
        throw new Error("Nothing to place");
      }
      layout.place(element, box);
      await act(() => layout.settle());
    },
    async show(next: StoryView, height: number) {
      rerender(board(next));
      layout.place(content, { height });
      await act(() => layout.settle());
    },
  };
}

type User = ReturnType<typeof userEvent.setup>;

async function blockFromMargin(user: User): Promise<void> {
  await user.click(screen.getByRole("button", { name: "Kim, passage 2" }));
  await user.click(screen.getByRole("button", { name: "Block" }));
}

async function blockFromMenu(user: User): Promise<void> {
  await user.click(screen.getByText("Nobody moved."));
  await user.click(screen.getByRole("button", { name: "More for Kim" }));
  await user.click(await screen.findByRole("menuitem", { name: "Block Kim" }));
}

/** The nearest box round an element that is taken out of the page's flow. */
function placeOf(element: Element): HTMLElement {
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    if (["absolute", "fixed"].includes(getComputedStyle(at).position)) {
      return at;
    }
  }

  return document.body;
}

/** The one in the dock, as a desk also has one in the page. */
function writeButton(): Element {
  return screen.getAllByRole("button", { name: "Write your passage" }).at(-1) ?? document.body;
}

/** The box whose height the page takes as the dock's: the one held at the bottom, less its holder. */
function dockOf(element: Element): Element | null {
  return placeOf(element).firstElementChild;
}
