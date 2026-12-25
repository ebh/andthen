import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StoryView } from "../../shared/api";
import { drafts } from "../services/drafts";
import { ME, OTHER, THIRD, jsonResponse, passageBy, storyView } from "../testing/testFixtures";
import { useWriting } from "./useWriting";

vi.mock("../services/lastReadPassage", () => ({
  lastReadPassage: { reach: () => undefined },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const writers = [ME, OTHER, THIRD];
const myTurn = storyView({ participants: writers, holderId: ME, lastWriterId: OTHER, version: 3 });
const theirTurn = storyView({
  participants: writers,
  holderId: OTHER,
  lastWriterId: OTHER,
  version: 4,
});
const myNextTurn = storyView({
  participants: writers,
  holderId: ME,
  lastWriterId: OTHER,
  version: 6,
});

describe("a draft in two tabs", () => {
  // Pins that the tab which did not send cannot add the same passage again on the next turn.
  it("goes when the story shows its words, though this tab never sent them", () => {
    const { writing, show } = setUp(myTurn);
    act(() => {
      writing().edit("The gate creaked ");
    });

    show({
      ...theirTurn,
      passages: [...theirTurn.passages, passageBy(ME, "c9", "The gate creaked")],
    });

    expect(writing()).toMatchObject({ draft: "", composing: false, turnLost: null });
  });

  it("keeps words that match a passage the story held all along", () => {
    const mine = { ...myTurn, passages: [...myTurn.passages, passageBy(ME, "c9", "Rain.")] };
    const { writing, show } = setUp(mine);
    act(() => {
      writing().edit("Rain.");
    });

    show({ ...theirTurn, passages: mine.passages });

    expect(writing().draft).toBe("Rain.");
  });

  // Pins that a passage the other tab has dealt with is forgotten here too, so that writing its words
  // again is not taken for the passage sent before.
  it("keeps words typed again after the other tab cleared a draft that was sent", () => {
    const mine = { ...myTurn, passages: [...myTurn.passages, passageBy(ME, "c9", "Rain.")] };
    drafts.save(ME, { text: "Rain fell.", startsParagraph: false, sentAfter: "c1" });
    const { writing } = setUp(mine);
    otherTab(() => {
      drafts.clear(ME);
    });

    act(() => {
      writing().edit("Rain.");
    });

    expect(writing().draft).toBe("Rain.");
  });

  it("follows what the other tab types, picks and clears", () => {
    const { writing } = setUp(myTurn);

    otherTab(() => {
      drafts.save(ME, {
        text: "Typed there",
        startsParagraph: true,
        sentAfter: null,
        replacedDraft: "Before",
      });
    });
    expect(writing()).toMatchObject({
      draft: "Typed there",
      startsParagraph: true,
      hasReplacedDraft: true,
    });
    otherTab(() => {
      drafts.clear(ME);
    });
    expect(writing().draft).toBe("");
  });

  it("keeps the words it is sending while the other tab types", async () => {
    const reply = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", () => reply.promise);
    const { writing } = setUp(myTurn);
    act(() => {
      writing().edit("Sent from here");
    });
    act(() => {
      writing().send();
    });

    otherTab(() => {
      drafts.save(ME, { text: "Typed there", startsParagraph: false, sentAfter: null });
    });

    expect(writing()).toMatchObject({ draft: "Sent from here", sending: true });
    reply.resolve(jsonResponse(500, { error: "internal_error" }));
    await waitFor(() => {
      expect(writing().sending).toBe(false);
    });
  });

  it("keeps the other tab's words when its own are added, and shows them", async () => {
    const reply = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", () => reply.promise);
    const { writing, show } = setUp(myTurn);
    act(() => {
      writing().edit("Sent from here");
    });
    act(() => {
      writing().send();
    });
    otherTab(() => {
      drafts.save(ME, {
        text: "Typed there",
        startsParagraph: true,
        sentAfter: null,
        replacedDraft: "Before",
      });
    });

    await act(async () => {
      reply.resolve(jsonResponse(201, { passageId: "c9" }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    show({
      ...theirTurn,
      passages: [...theirTurn.passages, passageBy(ME, "c9", "Sent from here")],
    });

    expect(writing()).toMatchObject({
      draft: "Typed there",
      startsParagraph: true,
      hasReplacedDraft: true,
      sending: false,
    });
    expect(drafts.read(ME).text).toBe("Typed there");
  });
});

// Pins that a page still open after a sign-out cannot put the old writer's words back on the device.
it("drops the draft of a page that is open when its writer signs out", () => {
  const { writing } = setUp(myTurn);
  act(() => {
    writing().edit("Private words");
  });

  act(() => {
    drafts.clearAll();
  });
  act(() => {
    writing().setStartsParagraph(true);
  });

  expect(writing().draft).toBe("");
  expect(drafts.read(ME).text).toBe("");
});

it("drops the words being sent when their writer signs out, though the send then fails", async () => {
  const reply = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", () => reply.promise);
  const { writing } = setUp(myTurn);
  act(() => {
    writing().edit("Private words");
  });
  act(() => {
    writing().send();
  });

  act(() => {
    drafts.clearAll();
  });
  reply.resolve(jsonResponse(500, { error: "internal_error" }));
  await waitFor(() => {
    expect(writing().sending).toBe(false);
  });

  expect(writing().draft).toBe("");
});

it("brings the writer's own words back after a reload", () => {
  const first = setUp(myTurn);
  act(() => {
    first.writing().edit("My own words");
  });
  act(() => {
    first.writing().pick("A suggestion.");
  });
  first.unmount();

  const { writing } = setUp(myTurn);
  expect(writing()).toMatchObject({ draft: "A suggestion.", hasReplacedDraft: true });
  act(() => {
    writing().restore();
  });

  expect(writing().draft).toBe("My own words");
});

describe("a turn that ends", () => {
  // Pins that a phone offers "Write your passage" on the next turn: a field that leaves the page
  // reports no blur.
  it("takes the focus with the field", () => {
    const { writing, show } = setUp(myTurn);
    act(() => {
      writing().setFocused(true);
    });

    show(theirTurn);
    expect(writing()).toMatchObject({ composing: false, focused: false });
    show(myNextTurn);

    expect(writing().idle).toBe(true);
  });

  it.each([
    { title: "after others wrote", between: [theirTurn] },
    { title: "with the turns between unseen", between: [] },
  ])("takes its send error with it, $title", async ({ between }) => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline")));
    const { writing, show } = setUp(myTurn);
    await failToSend(writing);
    expect(writing().error).toMatch(/^Couldn’t add your passage/);

    for (const view of [...between, myNextTurn]) {
      show(view);
    }

    expect(writing().error).toBeNull();
  });

  // The turn a stale send names is over by definition, so its error is about the turn now shown.
  it("keeps the error of a stale send until the turn goes to someone else", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(jsonResponse(409, { error: "stale_turn" })));
    const { writing, show } = setUp(myTurn);
    await failToSend(writing);

    show(myNextTurn);
    expect(writing().error).toMatch(/^The story changed while you were writing/);
    show(theirTurn);
    show(myNextTurn);

    expect(writing().error).toBeNull();
  });
});

async function failToSend(writing: () => ReturnType<typeof useWriting>): Promise<void> {
  act(() => {
    writing().edit("The gate creaked");
  });
  act(() => {
    writing().send();
  });
  await waitFor(() => {
    expect(writing().error).not.toBeNull();
  });
}

/** Changes the storage as another tab would, which this window hears about only by the event. */
function otherTab(change: () => void): void {
  act(() => {
    change();
    window.dispatchEvent(new StorageEvent("storage", { key: "drafts" }));
  });
}

function setUp(view: StoryView) {
  const { result, rerender, unmount } = renderHook(
    (shown: StoryView) =>
      useWriting({
        storyId: "abc12",
        view: shown,
        refetch: () => undefined,
        onTermsMissing: () => undefined,
        onTermsRefusedAgain: () => undefined,
        onTextRefused: () => undefined,
        now: 0,
      }),
    { initialProps: view },
  );

  return { writing: () => result.current, show: rerender, unmount };
}
