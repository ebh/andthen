import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ME, OTHER, jsonResponse, passageBy, storyView } from "../../client/testing/testFixtures";
import { announcement } from "../../client/platform/platformAnnounce";
import type { Store } from "../../client/services/store";
import { letEarlyPressesPass, inTheme, renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { StoryBoard } from "./StoryBoard";

const device = await vi.hoisted(async () => {
  const { createStore } = await import("../../client/services/store");
  const keyboard: Store<number> & { update: (next: () => number) => void } = createStore(0);

  return { fontScale: 1, keyboard };
});

vi.mock("tamagui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("tamagui")>()),
  isWeb: false,
}));
vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/hooks/useFontScale", () => ({ useFontScale: () => device.fontScale }));
vi.mock("../../client/platform/platformKeyboard", () => ({ keyboardHeight: device.keyboard }));
vi.mock("../shell/useScreenInsets", () => ({ useScreenInsets: () => ({ top: 47, bottom: 34 }) }));

afterEach(() => {
  device.fontScale = 1;
  device.keyboard.update(() => 0);
  window.localStorage.clear();
  vi.unstubAllGlobals();
  setViewport(0, 0);
});

const myTurn = {
  ...storyView({ participants: [ME, OTHER, "p-4"], holderId: ME, lastWriterId: OTHER }),
  passages: [passageBy(OTHER, "c1", "The lamp went out.")],
};

function board() {
  return (
    <StoryBoard
      onAnsweredLate={() => undefined}
      storyId="abc12"
      view={myTurn}
      refreshFailed={false}
      refetch={() => undefined}
    />
  );
}

describe("StoryBoard in a store app", () => {
  // Pins the paragraph keys of a phone keyboard, which cannot be stopped from reaching the field:
  // Return at the very start asks for a new paragraph, and Backspace there takes it back.
  it("starts and joins a paragraph from the start of the field", async () => {
    setViewport(390, 844);
    renderPage(board());
    const user = userEvent.setup();
    const field = screen.getByLabelText<HTMLTextAreaElement>("Your passage");
    await user.type(field, "Hello");
    field.setSelectionRange(0, 0);
    fireEvent.select(field);

    fireEvent.change(field, { target: { value: "\nHello" } });
    expect(field).toHaveValue("Hello");
    expect(paragraphBox()).toBeChecked();

    field.setSelectionRange(0, 0);
    fireEvent.select(field);
    fireEvent.keyDown(field, { key: "Backspace" });
    expect(paragraphBox()).not.toBeChecked();
    expect(field).toHaveValue("Hello");

    // Elsewhere in the text both keys are just keys.
    field.setSelectionRange(5, 5);
    fireEvent.select(field);
    fireEvent.change(field, { target: { value: "Hello\n" } });
    expect(field).toHaveValue("Hello\n");
    expect(paragraphBox()).not.toBeChecked();
  });

  // Pins that a narrow phone, or large text, has no room for the word and shows a sign that is
  // still named "Suggest".
  it.each([
    { name: "a narrow phone", width: 375, fontScale: 1, word: false },
    { name: "large text", width: 430, fontScale: 1.5, word: false },
    { name: "a roomy phone", width: 430, fontScale: 1, word: true },
  ])("names the suggest button on $name", async ({ width, fontScale, word }) => {
    setViewport(width, 844);
    device.fontScale = fontScale;
    renderPage(board());

    await userEvent.setup().type(screen.getByLabelText("Your passage"), "Hi");

    const suggest = screen.getByRole("button", { name: "Suggest" });
    expect(suggest.textContent === "Suggest").toBe(word);
  });

  // Pins that large text gives the turn bar fewer faces on a phone, so whose turn it is still fits.
  it("drops the other faces from the turn bar for large text", () => {
    setViewport(430, 844);
    device.fontScale = 1.5;
    renderPage(board());

    expect(screen.getByRole("button", { name: /Story details$/ })).not.toHaveTextContent("+");
  });

  it("counts the faces it has no room for", () => {
    setViewport(430, 844);
    renderPage(board());

    expect(screen.getByRole("button", { name: /Story details$/ })).toHaveTextContent("+1");
  });

  it("opens the story's details in a sheet", async () => {
    setViewport(390, 844);
    renderPage(board());

    await userEvent.setup().click(screen.getByRole("button", { name: /Story details$/ }));

    expect(await screen.findByRole("heading", { name: "The story" })).toBeInTheDocument();
  });

  // Pins that a store app says a failure aloud: iOS does not read an alert that appears.
  it("announces a report of a suggestion that did not go", async () => {
    setViewport(390, 844);
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>((url) =>
        JSON.stringify(url).includes("/suggestions")
          ? Promise.resolve(jsonResponse(200, { suggestions: ["A bell."] }))
          : Promise.reject(new TypeError("offline")),
      ),
    );
    renderPage(board());
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your passage"), "Hi");
    // A press in a store app leaves the focus in the field.
    fireEvent.click(screen.getByRole("button", { name: "Suggest" }));
    await user.click(await screen.findByRole("button", { name: "Report suggestion 1" }));

    await user.click(screen.getByRole("button", { name: "Sexual content" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t send your report.");
    expect(announcement.getSnapshot()).toContain("Couldn’t send your report.");
  });

  // Pins that a yes that was not saved is said aloud, and shows above the buttons at large text, where
  // the space under them can be off the screen.
  it("says that consent to suggestions was not saved", async () => {
    setViewport(390, 844);
    device.fontScale = 1.5;
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>((url) =>
        JSON.stringify(url).includes("/suggestions")
          ? Promise.resolve(jsonResponse(403, { error: "suggestion_consent_missing" }))
          : Promise.resolve(jsonResponse(500, { error: "internal_error" })),
      ),
    );
    renderPage(board());
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Your passage"), "Hi");
    // A press in a store app leaves the focus in the field.
    fireEvent.click(screen.getByRole("button", { name: "Suggest" }));

    const agree = await screen.findByRole("button", { name: "Continue" });
    letEarlyPressesPass();
    await user.click(agree);

    const error = await screen.findByRole("alert");
    expect(error).toHaveTextContent("Couldn’t save your choice.");
    expect(announcement.getSnapshot()).toContain("Couldn’t save your choice.");
    expect(error.compareDocumentPosition(screen.getByRole("button", { name: "Continue" }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  // Pins that a name on a button grows with the text: "Everyone" was cut to "Every…". One passage is
  // enough for the list, which is where a phone's reader blocks its author.
  it("gives the writers' names room at a large text size, and lists even one passage", async () => {
    setViewport(390, 844);
    device.fontScale = 3;
    renderPage(board());
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Story details$/ }));

    await user.click(await screen.findByRole("button", { name: "Who wrote what" }));

    const everyone = await screen.findByRole("button", { name: "Everyone" });
    expect(getComputedStyle(everyone).maxWidth).toBe("350px");
    expect(screen.queryByRole("button", { name: "Go to the start" })).not.toBeInTheDocument();
  });

  // Pins that the count of characters left is never cut short: "58 left" once read "5…".
  it("gives a tablet's count its whole width at a large text size", () => {
    setViewport(800, 900);
    device.fontScale = 3;
    renderPage(board());

    fireEvent.change(screen.getByLabelText("Your passage"), {
      target: { value: "a".repeat(222) },
    });

    const { flexShrink } = getComputedStyle(screen.getByText("58 left"));
    expect(flexShrink).toBe("0");
  });

  // Pins that a tablet's tools move from the page to the foot of the screen while the keyboard is up.
  it("moves a tablet's writing tools above the keyboard", async () => {
    setViewport(800, 900);
    const { rerender } = renderPage(board());
    const field = screen.getByLabelText("Your passage");
    await userEvent.setup().type(field, "Hi");
    const inPage = addButton();

    act(() => {
      device.keyboard.update(() => 300);
    });
    rerender(inTheme(board()));

    await waitFor(() => {
      expect(addButton()).not.toBe(inPage);
    });
    expect(screen.getAllByRole("button", { name: "Add to the story" })).toHaveLength(1);
    expect(screen.getByRole("checkbox", { name: "New paragraph" })).toBeInTheDocument();
  });
});

function paragraphBox(): HTMLElement {
  return screen.getByRole("checkbox", { name: "New paragraph" });
}

function addButton(): HTMLElement {
  return screen.getByRole("button", { name: "Add to the story" });
}
