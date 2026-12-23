import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { PassageView } from "../../shared/api";
import { fakeBlocks, renderPage } from "../testing/testRender";
import { StoryText } from "./StoryText";

vi.mock("tamagui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("tamagui")>()),
  isWeb: false,
}));
vi.mock(
  "../../client/platform/platformHiddenLabels",
  () => import("../../client/platform/platformHiddenLabels.native"),
);

const passage: PassageView = {
  id: "c1",
  authorId: "p2",
  authorName: "Ben",
  text: "It opened nothing.",
  startsParagraph: true,
  createdAt: 1,
};

describe("StoryText in a store app", () => {
  // Pins that a blocked author's passage is words a reader can make sense of. iOS draws no blur on
  // text in a paragraph, so the web's filler letters would show as nonsense there and be read aloud.
  it("shows a short label in place of a hidden passage, and the passage once pressed", async () => {
    renderPage(
      <StoryText passages={[passage]} myUserId="p1" showAuthors={false} />,
      fakeBlocks({ blocked: [{ id: "b1", blockedUserId: "p2" }] }),
    );
    const story = screen.getByRole("region", { name: "The story so far" });
    const label = screen.getByRole("button", { name: "Hidden: you blocked Ben" });
    expect(story.textContent).toBe("Hidden: you blocked Ben");

    await userEvent.setup().click(label);

    expect(story.textContent).toBe("It opened nothing.");
  });
});
