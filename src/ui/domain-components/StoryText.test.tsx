// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hiddenPassageLabel } from "../../client/logic/blockMessages";
import type { PassageView } from "../../shared/api";
import { StoryText } from "./StoryText";
import { fakeBlocks, inTheme, renderPage } from "../testing/testRender";
import { setScreen } from "../testing/testScreen";

// jsdom treats every focus as keyboard focus; a test says which kind it means.
function focusIsFromKeyboard(fromKeyboard: boolean): void {
  // The original is called back with the element it was spied on, via `call`.
  // oxlint-disable-next-line typescript/unbound-method
  const matches = Element.prototype.matches;
  vi.spyOn(HTMLElement.prototype, "matches").mockImplementation(function (
    this: HTMLElement,
    selector,
  ) {
    return selector === ":focus-visible" ? fromKeyboard : matches.call(this, selector);
  });
}

beforeEach(() => {
  focusIsFromKeyboard(false);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const turns: PassageView[] = [
  turn("c1", "p1", "Ana", "A fox found a key.", true),
  turn("c2", "p2", "Ben", "It opened nothing.", false),
  turn("c3", "p1", "Ana", "Or so it seemed.", false),
  turn("c4", "p3", "Cat", "Morning came.", true),
];

function turn(
  id: string,
  authorId: string,
  authorName: string,
  text: string,
  startsParagraph: boolean,
): PassageView {
  return { id, authorId, authorName, text, startsParagraph, createdAt: 1 };
}

// Ana (user p1) is the signed-in user.
function storyElement(passages: readonly PassageView[] = turns, showAuthors = false) {
  return <StoryText passages={passages} myUserId="p1" showAuthors={showAuthors} />;
}

type ChangeBlock = (action: "block" | "unblock", userId: string) => void;

const blockingBen = { blocked: [{ id: "b1", blockedUserId: "p2" }] };

async function openMenu(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(firstAuthor(name));

  return screen.getByRole("menu");
}

function story(): HTMLElement {
  return screen.getByRole("region", { name: "The story so far" });
}

function highlighted(): (string | null)[] {
  return Array.from(story().querySelectorAll("mark")).map((mark) => mark.textContent);
}

function authorNames(): (string | null)[] {
  return screen.queryAllByRole("button").map((button) => button.textContent);
}

// Each paragraph lists its authors, so a name can appear more than once; the first is enough.
function firstAuthor(name: string): HTMLElement {
  const [button] = screen.getAllByRole("button", { name });
  if (button === undefined) {
    throw new Error(`No author button for ${name}`);
  }

  return button;
}

describe("StoryText", () => {
  it("shows authors on a narrow screen only when asked, and pins a turn highlight from the author's menu", async () => {
    const user = userEvent.setup();
    const { rerender } = renderPage(storyElement());
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(authorNames()).toEqual([]);

    rerender(inTheme(storyElement(turns, true)));
    expect(authorNames()).toEqual(["Ana", "Ben", "Cat"]);

    // A tap's emulated hover and focus must not highlight, or opening the menu would show a false pin.
    await user.hover(firstAuthor("Ana"));
    expect(highlighted()).toEqual([]);

    await openMenu(user, "Ana");
    await user.click(screen.getByRole("menuitemcheckbox", { name: "Highlight passages" }));
    expect(highlighted()).toEqual(["A fox found a key.", "Or so it seemed."]);

    await openMenu(user, "Ana");
    expect(screen.getByRole("menuitemcheckbox", { name: "Highlight passages" })).toBeChecked();
    await user.click(screen.getByRole("menuitemcheckbox", { name: "Highlight passages" }));
    expect(highlighted()).toEqual([]);

    await openMenu(user, "Ana");
    await user.click(screen.getByRole("menuitemcheckbox", { name: "Highlight passages" }));
    expect(highlighted()).toHaveLength(2);
    rerender(inTheme(storyElement(turns, false)));
    expect(authorNames()).toEqual([]);
    expect(highlighted()).toEqual([]);

    // The pin went with the authors: showing them again does not bring it back.
    rerender(inTheme(storyElement(turns, true)));
    expect(authorNames()).toEqual(["Ana", "Ben", "Cat"]);
    expect(highlighted()).toEqual([]);
  });

  it("lists authors beside each paragraph on a wide screen and highlights on hover or keyboard focus", async () => {
    setScreen({ wide: true, hover: true });
    const user = userEvent.setup();
    renderPage(storyElement());

    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(authorNames()).toEqual(["Ana", "Ben", "Cat"]);

    const ben = firstAuthor("Ben");
    await user.hover(ben);
    expect(highlighted()).toEqual(["It opened nothing."]);
    await user.unhover(ben);
    expect(highlighted()).toEqual([]);

    focusIsFromKeyboard(true);
    await user.tab();
    expect(firstAuthor("Ana")).toHaveFocus();
    expect(highlighted()).toEqual(["A fox found a key.", "Or so it seemed."]);

    await user.tab();
    expect(highlighted()).toEqual(["It opened nothing."]);
    await user.tab();
    expect(highlighted()).toEqual(["Morning came."]);
    await user.tab();
    expect(highlighted()).toEqual([]);
  });

  it("ignores hover and pointer focus on a wide screen that cannot hover, but still pins from the menu", async () => {
    setScreen({ wide: true, hover: false });
    const user = userEvent.setup();
    renderPage(storyElement());
    const ben = firstAuthor("Ben");

    await user.hover(ben);
    expect(highlighted()).toEqual([]);

    await user.tab();
    expect(firstAuthor("Ana")).toHaveFocus();
    expect(highlighted()).toEqual([]);

    await openMenu(user, "Ben");
    await user.click(screen.getByRole("menuitemcheckbox", { name: "Highlight passages" }));
    expect(highlighted()).toEqual(["It opened nothing."]);
  });

  it("joins turns into paragraphs and renders their text as plain text, never markup", () => {
    const hostile = "<img src=x onerror=alert(1)><b>bold</b>";
    renderPage(storyElement([...turns, turn("c5", "p1", "Ana", hostile, true)]));

    const paragraphs = story().querySelectorAll("p");
    expect(paragraphs).toHaveLength(3);
    // Exact text: toHaveTextContent trims, so it would miss a space before the first turn.
    expect(paragraphs[0]?.textContent).toBe(
      "A fox found a key. It opened nothing. Or so it seemed.",
    );
    expect(paragraphs[1]?.textContent).toBe("Morning came.");
    expect(within(story()).getByText(hostile)).toBeInTheDocument();
    expect(story().querySelector("img, b")).toBeNull();
  });

  // Pins that the page reports each author it shows and obscures one the list was not fetched
  // after, such as a blocked author whose ID a merge changed. Without it that author's passages
  // would show in full until a reload.
  it("reports its authors to the block list and obscures an author the list has not vouched for", () => {
    const authorsSeen = vi.fn<(userIds: readonly string[]) => void>();
    renderPage(
      storyElement(),
      fakeBlocks({ authorsSeen, vouchesFor: (userId) => userId !== "p2" }),
    );

    expect(authorsSeen).toHaveBeenCalledWith(["p1", "p2", "p3"]);
    expect(screen.getByRole("button", { name: hiddenPassageLabel("Ben") })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: hiddenPassageLabel("Cat") })).toBeNull();
  });

  // Pins that a blocked author's passage reaches the page only as a stand-in, that the user can
  // show it by press or key, that a changed block hides it again, and that the author menu's
  // picked offer reaches change. The rules are unit tested in blocks.test.ts, blockMessages.test.ts
  // and storyRules.test.ts; without this the page would show blocked text.
  it("obscures a blocked author's passage until pressed, hides it again when the block changes, keeps one notice row, and offers the author menu's change", async () => {
    const label = hiddenPassageLabel("Ben");
    const change = vi.fn<ChangeBlock>();
    const user = userEvent.setup();
    setScreen({ wide: true, hover: true });
    const { rerender } = renderPage(storyElement(), fakeBlocks({ ...blockingBen, change }));
    const progress = screen.getByRole("status");
    const failure = screen.getByRole("alert");
    const filler = screen.getByRole("button", { name: label }).querySelector("[aria-hidden]");
    expect(story().textContent).not.toContain("It opened nothing.");
    expect(story().textContent).toContain("A fox found a key.");
    expect(filler).toHaveAttribute("aria-hidden", "true");
    expect(filler).toHaveStyle({ filter: "blur(4px)" });
    expect(filler?.textContent).toHaveLength("It opened nothing.".length);
    expect(progress).toBeEmptyDOMElement();
    expect(failure).toBeEmptyDOMElement();

    await user.click(screen.getByRole("button", { name: label }));
    expect(screen.getByText("It opened nothing.")).toHaveFocus();
    expect(screen.queryByRole("button", { name: label })).not.toBeInTheDocument();
    expect(change).not.toHaveBeenCalled();

    // The same block after a reload keeps the passage shown; a new block hides it again.
    rerender(inTheme(storyElement(), fakeBlocks(blockingBen)));
    expect(screen.getByText("It opened nothing.")).toBeInTheDocument();
    rerender(inTheme(storyElement(), fakeBlocks({ blocked: [{ id: "b2", blockedUserId: "p2" }] })));
    expect(story().textContent).not.toContain("It opened nothing.");

    // A Space that is not prevented would also scroll the page. Which keys count is unit tested.
    const standIn = screen.getByRole("button", { name: label });
    expect(fireEvent.keyDown(standIn, { key: " " })).toBe(false);
    expect(screen.getByText("It opened nothing.")).toBeInTheDocument();

    // The notice row keeps its two live regions, so a screen reader announces what arrives.
    rerender(
      inTheme(
        storyElement(),
        fakeBlocks({
          blocked: [{ id: "b2", blockedUserId: "p2" }],
          change,
          error: "Couldn’t block.",
        }),
      ),
    );
    expect(screen.getByRole("status")).toBe(progress);
    expect(screen.getByRole("alert")).toBe(failure);
    expect(failure).toHaveTextContent("Couldn’t block.");

    // The menu's picked offer reaches change, which is disabled while a change is out.
    await openMenu(user, "Ben");
    await user.click(screen.getByRole("menuitem", { name: "Unblock Ben" }));
    expect(change).toHaveBeenCalledExactlyOnceWith("unblock", "p2");
    rerender(
      inTheme(
        storyElement(),
        fakeBlocks({ blocked: [{ id: "b2", blockedUserId: "p2" }], change, working: "Blocking…" }),
      ),
    );
    await openMenu(user, "Cat");
    expect(screen.getByRole("menuitem", { name: "Block Cat" })).toHaveAttribute("data-disabled");
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(firstAuthor("Cat")).toHaveFocus();
    });
    expect(highlighted()).toEqual([]);
  });
});
