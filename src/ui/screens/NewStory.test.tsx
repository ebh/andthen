import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

import { UNNOTICED_WAIT_MS } from "../../client/hooks/useHasWaited";
import { passageType } from "../../client/logic/passageFieldHeight";
import type * as FieldInView from "../../client/services/fieldInView";
import { keeperForDefaultName, keptName } from "../../client/services/ownName";
import { drafts } from "../../client/services/drafts";
import { announcement } from "../../client/platform/platformAnnounce";
import { openingDraft } from "../../client/services/openingDraft";
import { STORY_WAIT_LIMIT_MS } from "../../client/services/requestLimit";
import { jsonResponse } from "../../client/testing/testFixtures";
import { clerk, resetClerk, setSignedIn } from "../testing/clerkStub";
import { replace, setFocused } from "../testing/routerStub";
import { inTheme, renderPage, scrollingElement } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { NewStory } from "./NewStory";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("@clerk/expo", async () => (await import("../testing/clerkStub")).clerkModule);

const device = vi.hoisted(() => ({ fontScale: 1 }));
vi.mock("../../client/hooks/useFontScale", () => ({ useFontScale: () => device.fontScale }));

const fieldPlaces = vi.hoisted((): (() => FieldInView.FieldPlace)[] => []);
vi.mock("../../client/services/fieldInView", async (importOriginal) => {
  const actual = await importOriginal<typeof FieldInView>();

  return {
    createFieldInView: (...args: Parameters<typeof actual.createFieldInView>) => {
      const inView = actual.createFieldInView(...args);
      const focused: FieldInView.PageFields["focused"] = (place) => {
        fieldPlaces.push(place);
        inView.fields.focused(place);
      };

      return { ...inView, fields: { ...inView.fields, focused } };
    },
  };
});

vi.setConfig({ testTimeout: 15_000 });

const NEXT = /you get a link to share so others can join/;

beforeEach(() => {
  resetClerk();
  replace.mockClear();
  keptName.drop();
  drafts.clearAll();
  setViewport(390, 844);
  device.fontScale = 1;
  fieldPlaces.length = 0;
});

afterEach(() => {
  setFocused(true);
  vi.unstubAllGlobals();
});

// The words and the readiness of the button are newStory.test.ts's, and each name failure is
// userName.test.ts's. These sessions check that the page shows them and what a press does.
describe("NewStory", () => {
  // Pins the way through for someone new: the opening first, the name only once there is an opening,
  // and nothing sent or lost before both are there.
  it("takes a new writer on a phone from an empty page to a started story", async () => {
    const api = stubApi();
    api.name.push(jsonResponse(200, { displayName: null }));
    renderPage(<NewStory />);
    const user = userEvent.setup();

    expect(screen.getByRole("heading", { name: "New story" })).toBeInTheDocument();
    expect(screen.getByText(NEXT)).toBeInTheDocument();
    expect(screen.queryByLabelText("Your name")).not.toBeInTheDocument();
    const opening = screen.getByRole("textbox", { name: "Opening" });
    expect(opening).not.toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Agree and start" }));
    expect(opening).toHaveFocus();
    expect(screen.getByText("Write the opening…")).toBeInTheDocument();

    // Written: the page asks who they are, and takes them there.
    await user.type(opening, "It began. ");
    expect(screen.queryByText("Write the opening…")).not.toBeInTheDocument();
    expect(screen.queryByText(NEXT)).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Add your name" }));
    const name = screen.getByRole("textbox", { name: "Your name" });
    expect(name).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a name.");

    // Past the limit, a phone has room only for the short form of the count.
    await user.click(opening);
    await user.paste("x".repeat(280));
    expect(screen.getByText(/^\d+ over$/)).toBeInTheDocument();

    // The opening taken out again: the page says what is missing, and a press goes there.
    await user.clear(opening);
    expect(screen.getByText("Write the opening first")).toBeInTheDocument();
    await user.type(name, "Ada");
    await user.click(screen.getByRole("button", { name: "Agree and start" }));
    expect(opening).toHaveFocus();
    expect(api.sent).toEqual([]);

    // Refused: the words stay, and the reason goes with the next change.
    await user.type(opening, "It began. ");
    const refused = api.holdStory();
    await user.click(screen.getByRole("button", { name: "Agree and start" }));
    const starting = screen.getByRole("button", { name: "Starting…" });
    // A phone has no keys for the shortcut.
    expect(screen.queryByText("⌘↵")).not.toBeInTheDocument();
    expect(starting).toHaveAttribute("aria-busy", "true");
    expect(opening).toHaveAttribute("readonly");
    await user.click(starting);
    expect(api.sent).toEqual([
      { copyrightTermsVersion: 1, displayName: "Ada", opening: "It began. " },
    ]);
    refused(jsonResponse(500, { error: "internal_error" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(opening).toHaveValue("It began. ");

    await user.type(opening, "Slowly.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // A refused name says so beside the name, and typing another takes it away.
    await user.type(name, " L");
    const badName = api.holdStory();
    await user.click(screen.getByRole("button", { name: "Agree and start" }));
    badName(jsonResponse(400, { error: "text_not_allowed", field: "displayName" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That name breaks the rules. Pick another.",
    );
    expect(screen.getByRole("link", { name: "the rules" })).toBeInTheDocument();
    expect(name).toHaveFocus();
    expect(name).toHaveAccessibleDescription(/^That name breaks the rules/);
    await user.type(name, "y");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // An Enter that ends a word in an input method is not a press of Enter.
    const sentSoFar = api.sent.length;
    fireEvent.keyDown(name, { key: "Enter", isComposing: true });
    expect(api.sent).toHaveLength(sentSoFar);
    const accepted = api.holdStory();
    await user.keyboard("{Enter}");
    accepted(jsonResponse(201, { storyId: "abc12" }));
    await waitFor(() => {
      expect(replace).toHaveBeenCalledExactlyOnceWith("/abc12");
    });
    expect(api.sent.at(-1)).toEqual({
      copyrightTermsVersion: 1,
      displayName: "Ada Ly",
      opening: "It began. Slowly.",
    });
    expect(openingDraft.read(null)).toBe("");
  });

  // Pins where a refused opening is told and where the writer is taken: under the field, and into it
  // from the name, unless they have gone to the name since.
  it("tells a refused opening under the opening, and takes the writer back to it", async () => {
    const api = stubApi();
    api.name.push(jsonResponse(200, { displayName: null }));
    renderPage(<NewStory />);
    const user = userEvent.setup();
    const opening = screen.getByRole("textbox", { name: "Opening" });
    await user.type(opening, "It began.");
    await user.click(await screen.findByRole("button", { name: "Add your name" }));
    const name = screen.getByRole("textbox", { name: "Your name" });
    await user.type(name, "Ada");
    const refusal = { error: "text_not_allowed", field: "opening" };

    const first = api.holdStory();
    await user.keyboard("{Enter}");
    first(jsonResponse(400, refusal));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Couldn’t start the story. Part of the opening breaks the rules. Change it and try again.",
    );
    await waitFor(() => {
      expect(opening).toHaveFocus();
    });
    expect(opening).toHaveValue("It began.");
    expect(opening).toHaveAttribute("aria-invalid", "true");
    expect(opening).toHaveAccessibleDescription(/^Couldn’t start the story\./);
    expect(alert.compareDocumentPosition(name)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByRole("link", { name: "the rules" })).toHaveAttribute(
      "href",
      "/legal/terms-of-service",
    );

    // The name is not what was refused, so typing it says nothing about the opening.
    await user.type(name, " L");
    expect(screen.getByRole("alert")).toBe(alert);
    await user.type(opening, " Slowly.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(opening).toHaveAttribute("aria-invalid", "false");
    // Back to the very words refused: that try is over, and the reason does not return.
    await user.type(opening, "{Backspace>8}");
    expect(opening).toHaveValue("It began.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    const second = api.holdStory();
    await user.click(screen.getByRole("button", { name: "Agree and start" }));
    await user.click(name);
    second(jsonResponse(400, refusal));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(name).toHaveFocus();
  });

  // Pins that a refusal is never told about an opening other than the one it refused.
  it.each([
    { arrives: "before", title: "once the opening is another", takenToIt: true },
    { arrives: "after", title: "that arrives once the opening is another", takenToIt: false },
  ])("drops the refusal of an opening $title", async ({ arrives, takenToIt }) => {
    openingDraft.save("ana", "It began.", "");
    openingDraft.save("ben", "Ben’s.", "");
    clerk.userId = "ana";
    setSignedIn(true);
    const api = stubApi();
    api.name.push(jsonResponse(200, { displayName: "Ada" }));
    const page = renderPage(<NewStory />);
    const user = userEvent.setup();
    const opening = screen.getByRole("textbox", { name: "Opening" });
    const signInAs = (userId: string): void => {
      act(() => {
        clerk.userId = userId;
      });
      page.rerender(inTheme(<NewStory />));
    };
    const refused = api.holdStory();
    const refuse = () =>
      act(async () => {
        refused(jsonResponse(400, { error: "text_not_allowed", field: "opening" }));
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    await user.click(await screen.findByRole("button", { name: "Agree and start" }));
    screen.getByRole("button", { name: "Starting…" }).focus();

    if (arrives === "before") {
      await refuse();
      await screen.findByRole("alert");
      signInAs("ben");
    } else {
      signInAs("ben");
      await refuse();
    }

    expect(opening).toHaveValue("Ben’s.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(opening).toHaveAttribute("aria-invalid", "false");
    expect(document.activeElement === opening).toBe(takenToIt);
  });

  // Pins that the terms stay with the button after a refusal that is told under the opening, however
  // the try before it ended: the short screen has no long error to make room for.
  it("keeps the terms in the dock when a refused opening follows a try with no answer", async () => {
    setViewport(390, 430);
    const api = stubApi();
    api.name.push(jsonResponse(200, { displayName: "Ada" }));
    renderPage(<NewStory />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "Opening" }), "It began.");
    const button = await screen.findByRole("button", { name: "Agree and start" });
    api.holdStory();
    const second = api.holdStory();
    vi.useFakeTimers();
    try {
      fireEvent.click(button);
      await act(() => vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS));
      fireEvent.click(button);
      second(jsonResponse(400, { error: "text_not_allowed", field: "opening" }));
      await act(() => vi.advanceTimersByTimeAsync(0));
    } finally {
      vi.useRealTimers();
    }

    expect(await screen.findByRole("alert")).toHaveTextContent("An earlier try may have worked");
    const lengthBar = screen.getByRole("progressbar", { hidden: true });
    expect(lengthBar.compareDocumentPosition(screen.getByText(/You agree to the/))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  // Pins that a browser's keyboard, which takes height only from what is visible, leaves a
  // tablet's action above it. In the page, the field's own scrolling holds the button under it.
  it("docks the action when a browser's keyboard leaves a tablet too short", () => {
    setViewport(834, 1210);
    stubApi();
    renderPage(<NewStory />);
    const opening = screen.getByRole("textbox", { name: "Opening" });
    const scrolls = () => {
      let node = opening.parentElement;
      while (node !== null && getComputedStyle(node).overflowY !== "auto") {
        node = node.parentElement;
      }

      return node;
    };
    const action = { name: /^(Add your name|Agree and start)$/ };
    expect(scrolls()).toContainElement(screen.getByRole("button", action));

    vi.stubGlobal("visualViewport", { width: 834, height: 450, scale: 1 });
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(scrolls()).not.toContainElement(screen.getByRole("button", action));
    vi.unstubAllGlobals();
  });

  // Pins that the page keeps room for a line as tall as the device draws it, not the unscaled one.
  it("measures the opening's line at the device's text size", () => {
    device.fontScale = 3;
    stubApi();
    renderPage(<NewStory />);

    fireEvent.focus(screen.getByRole("textbox", { name: "Opening" }));

    expect(fieldPlaces.at(-1)?.().caret?.lineHeight).toBe(passageType(false).lineHeight * 3);
  });

  it("lets a writer with a name start from the keyboard on a desk, and stops at the limit", async () => {
    setViewport(1440, 900);
    const api = stubApi();
    api.name.push(jsonResponse(200, { displayName: "Ada" }));
    renderPage(<NewStory />);
    const user = userEvent.setup();
    const opening = screen.getByRole("textbox", { name: "Opening" });

    expect(opening).toHaveFocus();
    expect(screen.getByRole("heading", { name: "New story" })).toBeInTheDocument();
    expect(screen.getAllByText(NEXT)).toHaveLength(1);

    await user.paste("x".repeat(282));
    expect(screen.getByText("2 characters over")).toBeInTheDocument();
    expect(announcement.getSnapshot()).toBe("Over the limit by 2.");
    expect(screen.queryByText("⌘↵")).not.toBeInTheDocument();
    expect(opening).toHaveAttribute("aria-invalid", "true");
    await user.keyboard("{Meta>}{Enter}{/Meta}");
    expect(await screen.findByText("Too long to start. 2 characters over.")).toBeInTheDocument();
    expect(api.sent).toEqual([]);

    await user.keyboard("{Backspace}{Backspace}");
    expect(announcement.getSnapshot()).toBe("Back under the limit.");
    expect(opening).toHaveAttribute("aria-invalid", "false");
    expect(await screen.findByText("⌘↵")).toBeInTheDocument();
    const accepted = api.holdStory();
    await user.keyboard("{Meta>}{Enter}{/Meta}");
    // On its way: the shortcut goes, and what is typed now would not be in the story.
    expect(screen.queryByText("⌘↵")).not.toBeInTheDocument();
    fireEvent.change(opening, { target: { value: "Too late." } });
    expect(opening).toHaveValue("x".repeat(280));
    accepted(jsonResponse(201, { storyId: "abc12" }));
    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/abc12");
    });
    expect(api.sent).toEqual([
      { copyrightTermsVersion: 1, displayName: "Ada", opening: "x".repeat(280) },
    ]);
  });

  // Pins that a writer who goes away and comes back finds their words, and a story still on its way,
  // which a second press would otherwise send twice.
  it("keeps the opening, and a story on its way, for the next visit", async () => {
    const api = stubApi();
    api.name.push(jsonResponse(200, { displayName: "Ada" }));
    const first = renderPage(<NewStory />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "Opening" }), "It began.");
    const refused = api.holdStory();
    await user.click(await screen.findByRole("button", { name: "Agree and start" }));
    first.unmount();

    const second = renderPage(<NewStory />);
    expect(screen.getByRole("textbox", { name: "Opening" })).toHaveValue("It began.");
    expect(screen.getByRole("button", { name: "Starting…" })).toBeInTheDocument();
    await act(async () => {
      refused(jsonResponse(500, { error: "internal_error" }));
      await Promise.resolve();
    });
    expect(await screen.findByRole("alert")).toBeInTheDocument();

    // Started while they are away again: the page they come back to does not offer it a second time.
    const accepted = api.holdStory();
    await user.click(screen.getByRole("button", { name: "Agree and start" }));
    second.unmount();
    renderPage(<NewStory />);
    await act(async () => {
      accepted(jsonResponse(201, { storyId: "abc12" }));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByRole("textbox", { name: "Opening" })).toHaveValue("");
    });
  });

  // Pins that a story does not pull its writer off the page they went on to, and that the page left
  // open under it does not offer the story again.
  it("opens the story only for a writer who is still on the page", async () => {
    const api = stubApi();
    api.name.push(jsonResponse(200, { displayName: "Ada" }));
    renderPage(<NewStory />);
    const user = userEvent.setup();
    const opening = screen.getByRole("textbox", { name: "Opening" });
    await user.type(opening, "It began.");
    const accepted = api.holdStory();
    await user.click(await screen.findByRole("button", { name: "Agree and start" }));

    setFocused(false);
    accepted(jsonResponse(201, { storyId: "abc12" }));

    await waitFor(() => {
      expect(opening).toHaveValue("");
    });
    expect(replace).not.toHaveBeenCalled();
  });

  it("asks for another name when the first was refused while the writer was away", async () => {
    const api = stubApi();
    api.name.push(jsonResponse(200, { displayName: null }));
    const first = renderPage(<NewStory />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "Opening" }), "It began.");
    await user.click(await screen.findByRole("button", { name: "Add your name" }));
    const refused = api.holdStory();
    await user.keyboard("Ada{Enter}");
    first.unmount();
    await act(async () => {
      refused(jsonResponse(400, { error: "text_not_allowed", field: "displayName" }));
      await Promise.resolve();
    });

    api.name.push(jsonResponse(200, { displayName: null }));
    renderPage(<NewStory />);
    expect(await screen.findByRole("alert")).toHaveTextContent("That name breaks the rules.");
    await user.type(screen.getByRole("textbox", { name: "Your name" }), "Ada L");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Your name" })).toHaveValue("Ada L");
  });

  // Pins that a name refused for someone signed out is not held against the account they sign in to,
  // whether it was refused with the page open or closed.
  it.each(["open", "closed"] as const)(
    "drops a refusal with the page %s once a sign-in brings a name",
    async (page) => {
      const api = stubApi();
      api.name.push(jsonResponse(200, { displayName: null }));
      const first = renderPage(<NewStory />);
      const user = userEvent.setup();
      await user.type(screen.getByRole("textbox", { name: "Opening" }), "It began.");
      await user.click(await screen.findByRole("button", { name: "Add your name" }));
      const refused = api.holdStory();
      await user.keyboard("Ada{Enter}");
      if (page === "closed") {
        first.unmount();
      }
      await act(async () => {
        refused(jsonResponse(400, { error: "text_not_allowed", field: "displayName" }));
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      if (page === "closed") {
        api.name.push(jsonResponse(200, { displayName: null }));
        renderPage(<NewStory />);
      }
      await screen.findByRole("alert");

      act(() => {
        keeperForDefaultName()("Bea");
      });

      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.queryByRole("textbox", { name: "Your name" })).not.toBeInTheDocument();
      const started = api.holdStory();
      await user.click(screen.getByRole("button", { name: "Agree and start" }));
      expect(api.sent.at(-1)).toMatchObject({ displayName: "Bea" });
      await act(async () => {
        started(jsonResponse(201, { storyId: "abc12" }));
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    },
  );

  // Pins that a name still loading is not mistaken for one that has just arrived.
  it("keeps an earlier refusal while the name it refused is loading", async () => {
    const api = stubApi();
    api.name.push(jsonResponse(200, { displayName: "Ada" }));
    const first = renderPage(<NewStory />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "Opening" }), "It began.");
    const refused = api.holdStory();
    await user.click(await screen.findByRole("button", { name: "Agree and start" }));
    first.unmount();
    await act(async () => {
      refused(jsonResponse(400, { error: "text_not_allowed", field: "displayName" }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    keptName.drop();
    api.name.push(jsonResponse(200, { displayName: "Ada" }));
    renderPage(<NewStory />);

    expect(await screen.findByRole("alert")).toHaveTextContent("That name breaks the rules.");
    expect(screen.getByRole("textbox", { name: "Your name" })).toHaveValue("Ada");
  });

  // Pins that a name filled in for the writer can be changed when the rules have come to refuse it. It
  // has no field of its own until then.
  it("shows the field for a name that was filled in and is refused, and how far a new one goes", async () => {
    const api = stubApi();
    api.name.push(jsonResponse(200, { displayName: "Ada" }));
    renderPage(<NewStory />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "Opening" }), "It began.");
    const refused = api.holdStory();
    await user.click(await screen.findByRole("button", { name: "Agree and start" }));
    refused(jsonResponse(400, { error: "text_not_allowed", field: "displayName" }));

    const name = await screen.findByRole("textbox", { name: "Your name" });
    expect(name).toHaveFocus();
    expect(name).toHaveValue("Ada");
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    await user.clear(name);
    await user.type(name, "Zoe");
    await user.click(screen.getByRole("radio", { name: "This and future stories" }));
    const started = api.holdStory();
    await user.click(screen.getByRole("button", { name: "Agree and start" }));
    started(jsonResponse(201, { storyId: "abc12" }));

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/abc12");
    });
    expect(api.sent.at(-1)).toEqual({
      copyrightTermsVersion: 1,
      displayName: "Zoe",
      useDisplayNameIn: "this_and_future_stories",
      opening: "It began.",
    });
    expect(keptName.get()).toEqual({ type: "loaded", displayName: "Zoe" });
  });

  it("says why a story did not start, and when one started late", async () => {
    const api = stubApi();
    api.name.push(jsonResponse(200, { displayName: null }));
    renderPage(<NewStory />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "Opening" }), "It began.");
    await user.click(await screen.findByRole("button", { name: "Add your name" }));
    const refused = api.holdStory();
    await user.keyboard("Ada{Enter}");
    refused(jsonResponse(400, { error: "bad_request" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("That didn’t work. Try again.");
    expect(screen.queryByText(/^Your story has started/)).not.toBeInTheDocument();

    const late = api.holdStory();
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("button", { name: "Agree and start" }));
      await act(() => vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS));
      expect(screen.getByRole("alert")).toHaveTextContent("Check your stories");
      late(jsonResponse(201, { storyId: "abc12" }));
      await act(() => vi.advanceTimersByTimeAsync(0));
    } finally {
      vi.useRealTimers();
    }
    expect(await screen.findByText("Your story has started. It’s in your stories.")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Opening" })).toHaveValue("");
    expect(replace).not.toHaveBeenCalled();
  });

  // Pins that a first story that started late is told of although the page has moved on, and that the
  // name it gave its writer is filled in for the next one.
  it("tells a new writer whose try again was refused that the first try worked", async () => {
    const api = stubApi();
    api.name.push(jsonResponse(200, { displayName: null }));
    renderPage(<NewStory />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "Opening" }), "It began.");
    await user.click(await screen.findByRole("button", { name: "Add your name" }));
    await user.keyboard("Ada");
    const first = api.holdStory();
    const second = api.holdStory();
    api.name.push(
      jsonResponse(200, { displayName: "Ada" }),
      jsonResponse(200, { displayName: "Ada" }),
    );
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("button", { name: "Agree and start" }));
      await act(() => vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS));
      fireEvent.click(screen.getByRole("button", { name: "Agree and start" }));
      first(jsonResponse(201, { storyId: "abc12" }));
      await act(() => vi.advanceTimersByTimeAsync(0));
      second(jsonResponse(400, { error: "bad_request" }));
      await act(() => vi.advanceTimersByTimeAsync(0));
    } finally {
      vi.useRealTimers();
    }

    expect(await screen.findByText("Your story has started. It’s in your stories.")).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Your name" })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Opening" })).toHaveValue("");
  });

  it("checks the name again when it could not be checked, and says it is waiting", async () => {
    const api = stubApi();
    api.name.push(jsonResponse(500, { error: "internal_error" }));
    openingDraft.save(null, "It began.", "");
    renderPage(<NewStory />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Add your name" }));
    await waitFor(
      () => {
        expect(screen.getByText("Loading…")).toBeVisible();
      },
      { timeout: UNNOTICED_WAIT_MS * 3 },
    );
    // Pressed again while it waits, it sends nothing.
    await user.click(screen.getByRole("button", { name: "Agree and start" }));
    expect(api.sent).toEqual([]);
  });

  // Pins that the terms move into the page where the dock has no room for them, and are still said
  // before the story starts.
  it("says the terms in the page on a screen too short to dock them", async () => {
    setViewport(390, 300);
    const api = stubApi();
    api.name.push(jsonResponse(200, { displayName: "Ada" }));
    renderPage(<NewStory />);
    await userEvent.setup().type(screen.getByRole("textbox", { name: "Opening" }), "It began.");

    const terms = await screen.findByText(/You agree to the/);
    const lengthBar = screen.getByRole("progressbar", { hidden: true });
    expect(terms.compareDocumentPosition(lengthBar)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("goes to the opening for a press on the empty page under it", async () => {
    stubApi();
    renderPage(<NewStory />);
    const empty = scrollingElement().firstElementChild?.firstElementChild?.lastElementChild;

    await userEvent.setup().click(empty ?? document.body);

    expect(screen.getByRole("textbox", { name: "Opening" })).toHaveFocus();
  });

  it("shows each account its own opening, and takes one along into a sign-in", async () => {
    const api = stubApi();
    api.name.push(jsonResponse(200, { displayName: null }));
    openingDraft.save("ben", "Ben’s.", "");
    const page = renderPage(<NewStory />);
    const user = userEvent.setup();
    const opening = screen.getByRole("textbox", { name: "Opening" });
    expect(opening).toHaveValue("");
    await user.type(opening, "Before.");

    const signInAs = (userId: string | null): void => {
      act(() => {
        clerk.userId = userId;
        setSignedIn(userId !== null);
      });
      page.rerender(inTheme(<NewStory />));
    };
    signInAs("ana");
    expect(opening).toHaveValue("Before.");
    await user.type(opening, " After.");
    expect(openingDraft.read("ana")).toBe("Before. After.");

    // Written before Clerk said who this is: neither opening is lost.
    signInAs(null);
    await user.type(opening, "x");
    signInAs("ben");
    expect(opening).toHaveValue("Ben’s.");
    await user.type(opening, " More.");
    expect(openingDraft.read("ben")).toBe("Ben’s. More.");
    expect(openingDraft.read(null)).toBe("x");
    act(() => {
      drafts.clearAll();
    });
    expect(opening).toHaveValue("");
  });
});

/** Answers the name with what `name` holds, in order, then never. Each story waits for its answer. */
function stubApi() {
  const name: Response[] = [];
  const sent: unknown[] = [];
  const held: Promise<Response>[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    if (url === "/api/stories") {
      sent.push(typeof init?.body === "string" ? JSON.parse(init.body) : null);

      return held.shift();
    }

    return name.shift() ?? new Promise<Response>(() => undefined);
  });

  return {
    name,
    sent,
    holdStory() {
      const { promise, resolve } = Promise.withResolvers<Response>();
      held.push(promise);

      return resolve;
    },
  };
}
