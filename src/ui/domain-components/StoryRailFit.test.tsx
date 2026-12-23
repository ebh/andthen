import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ME, OTHER, THIRD, passageBy, storyView } from "../../client/testing/testFixtures";
import type { StoryView } from "../../shared/api";
import { fakeBlocks, renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { StoryBoard } from "./StoryBoard";

const layout = await vi.hoisted(async () =>
  (await import("../testing/testScreen")).installLayout(),
);

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/lastReadPassage", () => ({
  lastReadPassage: { reach: () => undefined },
}));

vi.setConfig({ testTimeout: 20_000 });

const ROW = 38;
const ACTIONS = 200;
const FOOT = 20;

beforeEach(() => {
  setViewport(1440, 900);
});

afterEach(() => {
  window.localStorage.clear();
  setViewport(0, 0);
});

const three = storyView({ participants: [ME, OTHER, THIRD], holderId: OTHER, lastWriterId: ME });
const oneLeft: StoryView = {
  ...three,
  passages: [...three.passages, passageBy("p-gone", "c9", "Then they left.")],
};

// Pins that the rail never cuts a writer in half, and never pushes its actions off the screen.
describe("the turn order in a rail with little room", () => {
  it("shows only whole writers, and offers the rest", async () => {
    const list = await openRail(three, 2 * ROW + FOOT);

    expect(shownHeight(list)).toBe(`${(2 * ROW).toString()}px`);
    await userEvent.setup().click(screen.getByRole("button", { name: "Show all 3" }));
    expect(screen.getByRole("button", { name: "Show fewer" })).toBeInTheDocument();
  });

  it("says when the only ones out of sight have left the story", async () => {
    await openRail(oneLeft, 3 * ROW + FOOT);

    expect(screen.getByRole("button", { name: "Show who left" })).toBeInTheDocument();
  });

  it("offers nothing more when everyone fits", async () => {
    await openRail(three, 3 * ROW);

    expect(screen.queryByRole("button", { name: /^Show/ })).not.toBeInTheDocument();
  });
});

/** Opens the page with `writersRoom` left for the writers above the rail's actions. */
async function openRail(view: StoryView, writersRoom: number): Promise<HTMLElement> {
  renderPage(
    <StoryBoard
      onAnsweredLate={() => undefined}
      storyId="abc12"
      view={view}
      refreshFailed={false}
      refetch={() => undefined}
    />,
    fakeBlocks(),
  );
  const rail = screen.getByRole("complementary", { name: "About this story" });
  const list = within(rail).getByRole("list", { name: "Turn order" });
  const actions = stackAround(within(rail).getByRole("button", { name: "Leave story" }));
  await size([parentOf(actions)], writersRoom + ACTIONS + 18);
  await size([actions], ACTIONS);
  await size(within(rail).getAllByRole("listitem"), ROW);
  const more = within(rail).queryByRole("button", { name: /^Show/ });
  if (more !== null) {
    await size([stackAround(more)], FOOT);
  }

  return list;
}

async function size(elements: Element[], height: number): Promise<void> {
  await act(async () => {
    for (const element of elements) {
      layout.place(element, { height });
    }
    await layout.settle();
  });
}

/** The stack a button sits in, past the elements that only wrap it. */
function stackAround(button: Element): Element {
  let element = parentOf(button);
  while (!element.classList.contains("is_View")) {
    element = parentOf(element);
  }

  return element;
}

function parentOf(element: Element): Element {
  if (element.parentElement === null) {
    throw new Error("Expected a parent");
  }

  return element.parentElement;
}

/** The height the list is held to: that of the nearest ancestor with a limit. */
function shownHeight(list: HTMLElement): string {
  let element: HTMLElement | null = list;
  while (element !== null && ["", "none"].includes(window.getComputedStyle(element).maxHeight)) {
    element = element.parentElement;
  }

  return element === null ? "" : window.getComputedStyle(element).maxHeight;
}
