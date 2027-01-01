import type { BottomSheetProps } from "@expo/ui";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EARLY_PRESS_MS } from "../../client/hooks/useIgnoreEarlyPress";
import { announcement } from "../../client/platform/platformAnnounce";
import { setSessionSource } from "../../client/services/sessionToken";
import { agreeToSuggestions, suggestionsSetting } from "../../client/services/suggestionsSetting";
import {
  ME,
  OTHER,
  jsonResponse,
  noContentResponse,
  storyView,
} from "../../client/testing/testFixtures";
import type { StoryView } from "../../shared/api";
import { holderOf, inTheme, letEarlyPressesPass, renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { StoryBoard } from "./StoryBoard";

const layout = await vi.hoisted(async () =>
  (await import("../testing/testScreen")).installLayout(),
);
const snapPointsOfSheet = vi.hoisted(() =>
  vi.fn<(snapPoints: BottomSheetProps["snapPoints"]) => void>(),
);

vi.mock("@expo/ui", async (importOriginal) => {
  const library = await importOriginal<typeof import("@expo/ui")>();

  return {
    ...library,
    BottomSheet: (props: BottomSheetProps) => {
      snapPointsOfSheet(props.snapPoints);

      return <library.BottomSheet {...props} />;
    },
  };
});
vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/lastReadPassage", () => ({
  lastReadPassage: { reach: () => undefined },
}));

vi.setConfig({ testTimeout: 15_000 });

beforeEach(() => {
  setViewport(0, 0);
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  setSessionSource(null);
  setViewport(0, 0);
});

const myTurn = storyView({ participants: [ME, OTHER], holderId: ME, lastWriterId: OTHER });
const theirTurn = storyView({ participants: [ME, OTHER], holderId: OTHER, lastWriterId: ME });
const TITLE = "Send story text to AI?";

const consentMissing = () => jsonResponse(403, { error: "suggestion_consent_missing" });
const suggestions = () => jsonResponse(200, { suggestions: ["One.", "Two.", "Three."] });

describe.each([
  {
    screenSize: "a phone",
    width: 390,
    shares: "1",
    place: () => within(screen.getByRole("dialog")),
  },
  { screenSize: "a desk", width: 1440, shares: "0", place: () => screen },
])("consent to suggestions on $screenSize", ({ width, shares, place }) => {
  // Pins the whole asking: "Not now" sends nothing and the next press asks again, a failed save can
  // be tried again, and one "Continue" then fetches what was asked for and keeps focus with it.
  it("is asked for, can be put off, and leads to the suggestions", async () => {
    setViewport(width, 900);
    const fetchMock = stubFetch(consentMissing(), consentMissing());
    renderPage(board(myTurn));
    const user = userEvent.setup();
    const field = screen.getByLabelText("Your passage");
    await user.type(field, "My words");

    await user.click(suggestButton());
    expect(await screen.findByRole("heading", { name: TITLE })).toBeInTheDocument();
    expect(announcement.getSnapshot()).toBe(TITLE);
    // Settings, which can stay open under a story, follows each answer.
    expect(suggestionsSetting.getSnapshot()).toEqual({ type: "notAgreed" });
    expect(place().getByRole("link", { name: "privacy policy" })).toHaveAttribute(
      "target",
      "_blank",
    );
    // A phone gives the two answers equal halves of the line.
    for (const name of ["Continue", "Not now"]) {
      expect(place().getByRole("button", { name })).toHaveStyle({ flexGrow: shares });
    }
    await user.click(place().getByRole("button", { name: "Not now" }));
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: TITLE })).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(field).toHaveFocus();
    });
    expect(field).toHaveValue("My words");
    expect(fetchMock).toHaveBeenCalledOnce();

    await user.click(suggestButton());
    await screen.findByRole("heading", { name: TITLE });
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    letEarlyPressesPass();
    await user.click(place().getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Can’t reach the server.");

    fetchMock.mockResolvedValueOnce(noContentResponse()).mockResolvedValueOnce(suggestions());
    await user.click(place().getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("button", { name: "One." })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: TITLE })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Suggestions" })).toHaveFocus();
    expect(
      fetchMock.mock.calls.slice(-2).map(([path, init]) => [init?.method, path]),
    ).toStrictEqual([
      ["PUT", "/api/users/me/suggestion-consent"],
      ["POST", "/api/stories/abc12/suggestions"],
    ]);
    expect(suggestionsSetting.getSnapshot()).toMatchObject({ type: "agreed" });
  });

  it("gives each answer the whole row once a label takes a second line", async () => {
    setViewport(390, 844);
    stubFetch(consentMissing());
    renderPage(board(myTurn));
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Your passage"));
    await user.click(suggestButton());
    await screen.findByRole("heading", { name: TITLE });
    const answers = () =>
      ["Continue", "Not now"].map((name) => place().getByRole("button", { name }));
    for (const answer of answers()) {
      expect(answer).not.toHaveStyle({ width: "100%" });
    }

    const label = place().getByText("Continue");
    layout.place(label.parentElement ?? label, { height: 40, width: 120 });
    await act(() => layout.settle());

    for (const answer of answers()) {
      expect(answer).toHaveStyle({ width: "100%" });
    }
  });

  // Pins that one press saves the yes once, and that no story text is asked for after the writer
  // has closed the statement, lost the turn or left the page while it was on its way.
  it.each(["closes it", "loses the turn", "leaves the page"])(
    "asks for nothing when the writer %s before the yes is saved",
    async (meanwhile) => {
      setViewport(width, 900);
      const saved = Promise.withResolvers<Response>();
      const fetchMock = stubFetch(consentMissing());
      fetchMock.mockReturnValueOnce(saved.promise);
      const { rerender, unmount } = renderPage(board(myTurn));
      const user = userEvent.setup();
      await user.click(screen.getByLabelText("Your passage"));
      await user.click(suggestButton());
      await screen.findByRole("heading", { name: TITLE });

      letEarlyPressesPass();
      const label = place().getByText("Continue");
      layout.place(label.parentElement ?? label, { height: 20, width: 120 });
      await act(() => layout.settle());
      await user.click(place().getByRole("button", { name: "Continue" }));
      expect(place().getByRole("button", { name: "Saving…" })).toHaveAttribute("aria-busy", "true");
      // Its shorter label leaves it the width it had, so "Not now" stays put.
      expect(place().getByText("Saving…").parentElement).toHaveStyle({ minWidth: "120px" });
      expect(place().getByRole("button", { name: "Not now" })).toBeDisabled();
      await user.click(place().getByRole("button", { name: "Saving…" }));
      expect(fetchMock).toHaveBeenCalledTimes(2);
      if (meanwhile === "closes it") {
        await user.click(place().getByRole("button", { name: "Close suggestions" }));
      } else if (meanwhile === "leaves the page") {
        unmount();
      } else {
        rerender(inTheme(board(theirTurn)));
      }
      saved.resolve(noContentResponse());
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("heading", { name: TITLE })).not.toBeInTheDocument();
      expect(screen.queryByText("Suggesting…")).not.toBeInTheDocument();
    },
  );
});

// Pins that the two answers sit side by side, and wrap at large text, on a phone's sheet as in the
// page. A phone on its side is as wide as a tablet and still opens the sheet.
it("sets the two answers in a row, in the sheet and in the page", async () => {
  setViewport(844, 390);
  stubFetch(consentMissing());
  renderPage(board(myTurn));
  const user = userEvent.setup();
  await user.click(screen.getByLabelText("Your passage"));
  await user.click(suggestButton());
  await screen.findByRole("heading", { name: TITLE });

  expect(screen.getByRole("dialog")).toContainElement(holderOf(continueButton()));
  expect(holderOf(continueButton())).toHaveStyle({ flexDirection: "row", flexWrap: "wrap" });

  act(() => {
    setViewport(834, 1210);
  });
  expect(holderOf(continueButton())).toHaveStyle({ flexDirection: "row", flexWrap: "wrap" });
});

// Pins that a second tap on Suggest, which on a phone on its side lands on "Continue", agrees to
// nothing, and that the button works and doesn't read as off. Without it a double tap agrees.
it("ignores a press in the first moment of the question", async () => {
  setViewport(844, 390);
  const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
  const fetchMock = stubFetch(consentMissing());
  fetchMock.mockResolvedValueOnce(noContentResponse()).mockResolvedValueOnce(suggestions());
  renderPage(board(myTurn));
  const user = userEvent.setup();
  await user.click(screen.getByLabelText("Your passage"));
  await user.click(suggestButton());
  await screen.findByRole("heading", { name: TITLE });

  clock.mockReturnValue(1000 + EARLY_PRESS_MS - 1);
  await user.click(continueButton());
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(continueButton()).toBeEnabled();
  expect(continueButton()).not.toHaveAttribute("aria-disabled", "true");

  clock.mockReturnValue(1000 + EARLY_PRESS_MS);
  await user.click(continueButton());
  expect(await screen.findByRole("button", { name: "One." })).toBeInTheDocument();
  clock.mockRestore();
});

// Pins that a refusal belongs to whoever asked, so that it can't undo the yes of a user who has
// signed in since.
it("leaves the next user's yes alone when the last user's request is refused", async () => {
  setViewport(1440, 900);
  const refused = Promise.withResolvers<Response>();
  const fetchMock = stubFetch();
  fetchMock.mockReturnValueOnce(refused.promise);
  renderPage(board(myTurn));
  const user = userEvent.setup();
  await user.click(screen.getByLabelText("Your passage"));
  await user.click(suggestButton());
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  setSessionSource({
    isLoaded: true,
    isSignedIn: true,
    getToken: () => Promise.resolve("token"),
  });
  fetchMock.mockResolvedValueOnce(noContentResponse());
  await agreeToSuggestions();
  refused.resolve(consentMissing());
  await screen.findByRole("heading", { name: TITLE });

  expect(suggestionsSetting.getSnapshot()).toMatchObject({ type: "agreed" });
});

// Pins that a phone's focus stays in the sheet when "Try again" goes from under it.
it("keeps focus on a phone's sheet when a failed request is tried again", async () => {
  setViewport(390, 900);
  const fetchMock = stubFetch();
  fetchMock.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(suggestions());
  renderPage(board(myTurn));
  const user = userEvent.setup();
  await user.click(screen.getByLabelText("Your passage"));
  await user.click(suggestButton());

  await user.click(await screen.findByRole("button", { name: "Try again" }));

  expect(await screen.findByRole("button", { name: "One." })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Suggestions" })).toHaveFocus();
});

// Pins that a phone's sheet opens to its full height for the question, so that a short screen does
// not hide the answer to it, and goes back to part height for the suggestions.
it("makes a phone's sheet tall only while it asks", async () => {
  setViewport(390, 900);
  const fetchMock = stubFetch(consentMissing());
  fetchMock.mockResolvedValueOnce(noContentResponse()).mockResolvedValueOnce(suggestions());
  renderPage(board(myTurn));
  const user = userEvent.setup();
  await user.click(screen.getByLabelText("Your passage"));
  await user.click(suggestButton());

  await screen.findByRole("heading", { name: TITLE });
  expect(snapPointsOfSheet).toHaveBeenLastCalledWith([{ fraction: 0.93 }]);
  letEarlyPressesPass();

  await user.click(screen.getByRole("button", { name: "Continue" }));
  await screen.findByRole("button", { name: "One." });
  expect(snapPointsOfSheet).toHaveBeenLastCalledWith([{ fraction: 0.7 }, { fraction: 0.93 }]);
});

// Pins that the Suggest button beside the statement starts nothing while the yes is on its way.
it("takes no second request from a desk's Suggest button while the yes is saving", async () => {
  setViewport(1440, 900);
  const saved = Promise.withResolvers<Response>();
  const fetchMock = stubFetch(consentMissing());
  fetchMock.mockReturnValueOnce(saved.promise).mockResolvedValueOnce(suggestions());
  renderPage(board(myTurn));
  const user = userEvent.setup();
  await user.click(screen.getByLabelText("Your passage"));
  await user.click(suggestButton());
  await screen.findByRole("button", { name: "Continue" });
  letEarlyPressesPass();
  await user.click(continueButton());

  await user.click(suggestButton());
  expect(fetchMock).toHaveBeenCalledTimes(2);
  saved.resolve(noContentResponse());

  expect(await screen.findByRole("button", { name: "One." })).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

function stubFetch(...responses: Response[]) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const response of responses) {
    fetchMock.mockResolvedValueOnce(response);
  }
  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
}

function continueButton(): HTMLElement {
  return screen.getByRole("button", { name: "Continue" });
}

function suggestButton(): HTMLElement {
  return screen.getByRole("button", { name: "Suggest" });
}

function board(view: StoryView) {
  return (
    <StoryBoard
      onAnsweredLate={() => undefined}
      storyId="abc12"
      view={view}
      refreshFailed={false}
      refetch={() => undefined}
    />
  );
}
