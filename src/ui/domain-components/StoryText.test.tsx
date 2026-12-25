import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { createTextPlaces } from "../../client/platform/platformTextPlaces";
import { hiddenLabels } from "../../client/platform/platformHiddenLabels";
import type { RevealedPassages } from "../../client/logic/blocks";
import type { PassageView } from "../../shared/api";
import { fakeBlocks, inTheme, renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { StoryText, type StoryTextProps } from "./StoryText";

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

const places = createTextPlaces();

// Ana (user p1) is the signed-in user.
function Story(props: Partial<StoryTextProps>) {
  const [picked, setPicked] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<RevealedPassages>(new Map());

  return (
    <StoryText
      passages={turns}
      firstNewPassageId={null}
      myUserId="p1"
      wide={false}
      marginBlank={false}
      places={places}
      blocks={fakeBlocks()}
      pickedPassageId={picked}
      onPick={setPicked}
      onUnpick={() => {
        setPicked(null);
      }}
      revealedPassages={revealed}
      onReveal={(passageId, blockId) => {
        setRevealed(new Map([...revealed, [passageId, blockId]]));
      }}
      lit={{ passageIds: [], flashCount: 0 }}
      onBlockChange={() => undefined}
      onReport={() => undefined}
      markRef={() => undefined}
      onStoreAppLinesPlaced={() => undefined}
      now={1}
      keepsFieldFocus={false}
      {...props}
    />
  );
}

function story(): HTMLElement {
  return screen.getByRole("region", { name: "The story so far" });
}

function nameOn(button: string): HTMLElement {
  return within(screen.getByRole("button", { name: button })).getByText("Ana");
}

describe("StoryText", () => {
  it("joins turns into paragraphs and renders their text as plain text, never markup", () => {
    const hostile = "<img src=x onerror=alert(1)><b>bold</b>";
    renderPage(<Story passages={[...turns, turn("c5", "p1", "Ana", hostile, true)]} />);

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

  it("puts the mark for new passages above the first one", () => {
    renderPage(<Story firstNewPassageId="c3" />);

    const mark = screen.getByRole("heading", { name: "New since you were here" });
    const following = (text: string) =>
      Boolean(
        mark.compareDocumentPosition(screen.getByText(text)) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
    expect(following("It opened nothing.")).toBe(false);
    expect(following("Or so it seemed.")).toBe(true);
  });

  // Pins that text by an author the page is still asking about stays off the page, and that nobody
  // can press to show it before the answer. Without it a tap could show a blocked author's words.
  it("shows an ellipsis for an author whose block is not known yet", () => {
    renderPage(<Story blocks={fakeBlocks({ vouchesFor: (userId) => userId !== "p2" })} />);

    expect(story().textContent).toContain("A fox found a key. … Or so it seemed.");
    expect(
      within(story()).getAllByRole("status", { name: "Loading the passage" }),
    ).not.toHaveLength(0);
    expect(within(story()).queryByRole("button", { name: /hidden/i })).toBeNull();
  });

  // Pins that a list that failed to load hides everyone else and claims no block. Without it a
  // blocked author's passages would show in full, or somebody would be called blocked who is not.
  it("hides every other author when the list failed to load, and calls nobody blocked", () => {
    renderPage(<Story blocks={fakeBlocks({ status: "failed" })} />);

    for (const name of ["Ben", "Cat"]) {
      expect(
        screen.getAllByRole("button", { name: hiddenLabels.passage(name, "blocksUnknown") }),
      ).not.toHaveLength(0);
    }
    expect(story().textContent).toContain("A fox found a key.");
    expect(story().textContent).not.toMatch(/blocked/i);
  });

  // Pins that a blocked author's passage reaches the page only as a stand-in, which a press or a
  // key replaces with the text. Without it the page would show blocked text.
  it("hides a blocked author's passage until it is pressed", async () => {
    const label = hiddenLabels.passage("Ben", "blocked");
    const blocks = fakeBlocks({ blocked: [{ id: "b1", blockedUserId: "p2" }] });
    const { rerender } = renderPage(<Story key="press" blocks={blocks} />);
    expect(screen.getByRole("button", { name: label })).toHaveTextContent(
      "Hidden: you blocked Ben",
    );
    expect(story().textContent).not.toContain("It opened nothing.");

    await userEvent.setup().click(screen.getByRole("button", { name: label }));
    expect(screen.getByText("It opened nothing.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: label })).not.toBeInTheDocument();

    rerender(inTheme(<Story key="space" blocks={blocks} />));
    // A Space that is not prevented would also scroll the page. Which keys count is unit tested.
    expect(fireEvent.keyDown(screen.getByRole("button", { name: label }), { key: " " })).toBe(
      false,
    );
    expect(screen.getByText("It opened nothing.")).toBeInTheDocument();
  });

  // Pins that a passage shown while nobody could say who is blocked does not stay readable once the
  // list arrives and says its author is.
  it("hides a passage shown while the list had failed once its author turns out to be blocked", async () => {
    const { rerender } = renderPage(<Story blocks={fakeBlocks({ status: "failed" })} />);
    const [passage] = screen.getAllByRole("button", {
      name: hiddenLabels.passage("Ben", "blocksUnknown"),
    });
    await userEvent.setup().click(passage ?? document.body);
    expect(story().textContent).toContain("It opened nothing.");

    const blocked = [{ id: "b1", blockedUserId: "p2" }];
    rerender(inTheme(<Story blocks={fakeBlocks({ blocked })} />));

    expect(story().textContent).not.toContain("It opened nothing.");
    expect(
      screen.getByRole("button", { name: hiddenLabels.passage("Ben", "blocked") }),
    ).toBeInTheDocument();
  });

  it("picks a passage by a press", async () => {
    const onPick = vi.fn<(passageId: string) => void>();
    renderPage(<Story onPick={onPick} />);

    await userEvent.setup().click(screen.getByText("Morning came."));

    expect(onPick).toHaveBeenCalledExactlyOnceWith("c4");
  });

  // Pins that a name answers for its own passages. Ana wrote either side of Ben here, and both of
  // her names once stood out for either of them.
  it("makes only the name of the passage under the pointer stand out, and only its own text", async () => {
    setViewport(1440, 900);
    renderPage(<Story wide />);
    const user = userEvent.setup();
    const [first, second] = [nameOn("Ana, passage 1"), nameOn("Ana, passage 3")];

    await user.hover(screen.getByText("Or so it seemed."));
    expect(first).toHaveStyle({ fontWeight: "400" });
    expect(second).toHaveStyle({ fontWeight: "600" });

    await user.unhover(screen.getByText("Or so it seemed."));
    expect(second).toHaveStyle({ fontWeight: "400" });

    const unlit = getComputedStyle(screen.getByText("Or so it seemed.")).backgroundColor;
    await user.hover(first);
    expect(first).toHaveStyle({ fontWeight: "600" });
    expect(second).toHaveStyle({ fontWeight: "400" });
    expect(screen.getByText("Or so it seemed.")).toHaveStyle({ backgroundColor: unlit });
    expect(screen.getByText("A fox found a key.")).not.toHaveStyle({ backgroundColor: unlit });
  });

  // Pins that a paragraph can see its passages' words to take its direction from. A browser skips any
  // child with a `dir`, and an all-Hebrew paragraph then ran from the left.
  it("lets a paragraph take its direction from its passages", () => {
    const hebrew = "הדלת נפתחה!";
    renderPage(<Story passages={[...turns, turn("c5", "p1", "Ana", hebrew, false)]} />);

    const passage = screen.getByText(hebrew);
    expect(passage.closest("p")).toHaveAttribute("dir", "auto");
    expect(passage.closest("p")?.querySelectorAll("[dir]")).toHaveLength(0);
  });
});
