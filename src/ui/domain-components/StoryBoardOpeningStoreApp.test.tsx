import { act, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { LayoutEvent, TextLayoutEvent } from "../../client/platform/platformTextPlaces";
import { ME, OTHER, THIRD, passageBy, storyView } from "../../client/testing/testFixtures";
import { renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { StoryBoard } from "./StoryBoard";

const layout = await vi.hoisted(async () =>
  (await import("../testing/testScreen")).installLayout(),
);
const reach = vi.hoisted(() => vi.fn<(storyId: string, passageId: string) => void>());
type DropFirst<T extends unknown[]> = T extends [unknown, ...infer Rest] ? Rest : never;
interface Row {
  onLayout: (event: LayoutEvent) => void;
  onTextLayout: (event: TextLayoutEvent) => void;
}
const rows = vi.hoisted(() => new Map<string, Partial<Row>>());

vi.mock("tamagui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("tamagui")>()),
  isWeb: false,
}));
vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/lastReadPassage", () => ({ lastReadPassage: { reach } }));
// A browser reports no lines of text, so the test reports them as the device would.
vi.mock("../../client/platform/platformTextPlaces", async () => {
  const { createTextPlaces } = await import("../../client/platform/platformTextPlaces.native");

  return {
    createTextPlaces: () => {
      const places = createTextPlaces();

      return {
        ...places,
        rowProps: (id: string, onPlaced: () => void) => {
          rows.set(id, { ...rows.get(id), ...places.rowProps(id, onPlaced) });

          return {};
        },
        paragraphProps: (
          id: string,
          ...rest: DropFirst<Parameters<typeof places.paragraphProps>>
        ) => {
          rows.set(id, { ...rows.get(id), ...places.paragraphProps(id, ...rest) });

          return {};
        },
      };
    },
  };
});

const VIEWPORT = 600;
const CONTENT = 2400;
const ROW = 400;
const BAR = 64;

beforeEach(() => {
  setViewport(390, 844);
});

afterEach(() => {
  window.localStorage.clear();
  rows.clear();
  setViewport(0, 0);
});

// Pins that a store app waits for the device to say where the text is. The page's size comes
// first, and a story opened on that alone would show, and count as read, the wrong passages.
it("opens after the writer's own passage once the device has placed the text", async () => {
  const passages = [
    passageBy(OTHER, "c1", "The lamp went out."),
    passageBy(ME, "c2", "I looked."),
    passageBy(OTHER, "c3", "Then a knock."),
    passageBy(THIRD, "c4", "The door opened."),
    passageBy(OTHER, "c5", "It was the postman."),
  ];
  const view = {
    ...storyView({ participants: [ME, OTHER, THIRD], holderId: OTHER, lastWriterId: THIRD }),
    passages,
    lastReadPassageId: null,
  };
  renderPage(
    <StoryBoard
      onAnsweredLate={() => undefined}
      storyId="abc12"
      view={view}
      refreshFailed={false}
      refetch={() => undefined}
    />,
  );
  await giveThePageItsSize();
  expect(layout.scrolls).toEqual([]);
  expect(reach).not.toHaveBeenCalled();

  act(() => {
    [...rows.values()].forEach((row, index) => {
      row.onTextLayout?.({
        nativeEvent: { lines: [{ text: passages[index]?.text ?? "", y: 0, height: 32 }] },
      });
      row.onLayout?.({ nativeEvent: { layout: { y: index * ROW } } });
    });
  });

  // The text above the third row, and the bar over the page, less the room kept above what is new.
  expect(layout.scrolls).toEqual([2 * ROW + BAR - VIEWPORT * 0.26]);
  expect(reach).toHaveBeenLastCalledWith("abc12", "c4", ["c1", "c2", "c3", "c4", "c5"]);
});

async function giveThePageItsSize(): Promise<void> {
  const story = screen.getByRole("region", { name: "The story so far" });
  const scroller = [...document.querySelectorAll("div")].find(
    (element) => getComputedStyle(element).overflowY === "auto" && element.contains(story),
  );
  const content = scroller?.firstElementChild;
  if (scroller === undefined || content === null || content === undefined) {
    throw new Error("The page has nothing to scroll");
  }
  layout.place(scroller, { height: VIEWPORT });
  layout.place(content, { height: CONTENT });
  await act(() => layout.settle());
}
