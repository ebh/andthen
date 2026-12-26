import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { createTextPlaces } from "../../client/platform/platformTextPlaces";
import type { PassageView } from "../../shared/api";
import { fakeBlocks, renderPage } from "../testing/testRender";
import { StoryText, type StoryTextProps } from "./StoryText";

vi.mock("tamagui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("tamagui")>()),
  isWeb: false,
}));
vi.mock(
  "../../client/platform/platformHiddenLabels",
  () => import("../../client/platform/platformHiddenLabels.native"),
);

const hidden = passageOf("c2", "p2", "It opened nothing.");

function passageOf(id: string, authorId: string, text: string): PassageView {
  return { id, authorId, authorName: "Ben", text, startsParagraph: false, createdAt: 1 };
}

function storyProps(props: Partial<StoryTextProps>): StoryTextProps {
  return {
    passages: [hidden],
    firstNewPassageId: null,
    myUserId: "p1",
    wide: false,
    marginBlank: false,
    places: createTextPlaces(),
    blocks: fakeBlocks({ blocked: [{ id: "b1", blockedUserId: "p2" }] }),
    pickedPassageId: null,
    onPick: () => undefined,
    onUnpick: () => undefined,
    revealedPassages: new Map(),
    onReveal: () => undefined,
    lit: { passageIds: [], flashCount: 0 },
    onBlockChange: () => undefined,
    onReport: () => undefined,
    markRef: () => undefined,
    onStoreAppLinesPlaced: () => undefined,
    now: 1,
    keepsFieldFocus: false,
    ...props,
  };
}

function story(): HTMLElement {
  return screen.getByRole("region", { name: "The story so far" });
}

describe("StoryText in a store app", () => {
  // Pins that a blocked author's passage stays off the page until it is asked for, and that what stands
  // in for it is what VoiceOver reads: iOS ignores a name given to text in a paragraph.
  it("shows a short label in place of a hidden passage, and asks for the passage once pressed", async () => {
    const onReveal = vi.fn<(passageId: string) => void>();
    renderPage(<StoryText {...storyProps({ onReveal })} />);
    const label = screen.getByRole("button", { name: "Hidden:\u00A0you\u00A0blocked\u00A0Ben" });
    expect(story().textContent.trim()).toBe("Hidden:\u00A0you\u00A0blocked\u00A0Ben");

    await userEvent.setup().click(label);

    expect(onReveal).toHaveBeenCalledExactlyOnceWith("c2", "b1");
  });

  // A store app finds each passage by counting the characters drawn before it. A wrong count puts the
  // passages after a hidden one in the wrong place, and with them where the reader has got to.
  it("counts the characters it draws for a passage shown, hidden and waiting", () => {
    const places = createTextPlaces();
    const placed = vi.spyOn(places, "paragraphProps");
    renderPage(
      <StoryText
        {...storyProps({
          places,
          passages: [
            passageOf("c1", "p1", "A fox found a key."),
            hidden,
            passageOf("c3", "p3", "Or so it seemed."),
            passageOf("c4", "p1", "Morning came."),
          ],
          blocks: fakeBlocks({
            blocked: [{ id: "b1", blockedUserId: "p2" }],
            vouchesFor: (userId) => userId !== "p3",
          }),
        })}
      />,
    );

    let from = 0;
    const counted = placed.mock.lastCall?.[1].map(({ id, length }) => {
      const text = story().textContent.slice(from, from + length);
      from += length + " ".length;

      return [id, text];
    });

    expect(counted).toEqual([
      ["c1", "A fox found a key."],
      ["c2", "\u00A0Hidden:\u00A0you\u00A0blocked\u00A0Ben\u00A0"],
      ["c3", "…"],
      ["c4", "Morning came."],
    ]);
  });
});
