import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { TurnAfterLeaving } from "../../client/logic/storyRules";
import { renderPage } from "../testing/testRender";
import { LeaveDialog } from "./LeaveDialog";

vi.mock("tamagui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("tamagui")>()),
  isWeb: false,
}));

// Pins words that stay true while a store app's alert is up, because it cannot change them.
it.each<{ turn: TurnAfterLeaving; says: string | null }>([
  { turn: { type: "passes_to", displayName: "Sam" }, says: "it passes to the next writer." },
  { turn: { type: "waits" }, says: "the story will wait for someone to join." },
  { turn: { type: "unchanged" }, says: null },
])("names no one when the turn is $turn.type", async ({ turn, says }) => {
  renderPage(
    <LeaveDialog
      open
      turnAfterLeaving={turn}
      hasDraft={false}
      returnFocusTo={() => null}
      onLeave={() => undefined}
      onCancel={() => undefined}
    />,
  );

  const question = await screen.findByRole("alertdialog");

  expect(question).not.toHaveTextContent("Sam");
  expect(/If it’s still your turn, ([^.]*\.)/.exec(question.textContent)?.[1] ?? null).toBe(says);
});
