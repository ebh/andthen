import { describe, expect, it, vi } from "vitest";

import { ME, OTHER, storyView, userIdOf } from "../testing/testFixtures";
import { createDrafts, EMPTY_DRAFT, type DeviceStorage } from "./drafts";

function memoryStorage(initial: string | null = null): DeviceStorage {
  let stored = initial;

  return {
    read: () => stored,
    write: (_key, value) => {
      stored = value;
    },
  };
}

const draft = { text: "The gull 👩‍👩‍👧‍👦 blinked. ", startsParagraph: true, sentAfter: null };

describe("drafts", () => {
  it("keeps one draft for each participant, for a page opened later", () => {
    const storage = memoryStorage();
    createDrafts(storage).save("aaaaa", draft);
    createDrafts(storage).save("bbbbb", {
      text: "Rain.",
      startsParagraph: false,
      sentAfter: null,
    });

    expect(createDrafts(storage).read("aaaaa")).toEqual(draft);
    expect(createDrafts(storage).read("bbbbb").text).toBe("Rain.");
    expect(createDrafts(storage).read("ccccc")).toEqual(EMPTY_DRAFT);
  });

  it("forgets one participant's draft when cleared or emptied, and all of them on request", () => {
    const kept = createDrafts(memoryStorage());
    kept.save("aaaaa", draft);
    kept.save("bbbbb", draft);
    kept.save("ccccc", draft);

    kept.clear("aaaaa");
    kept.save("bbbbb", { text: "  \n", startsParagraph: true, sentAfter: null });

    expect(kept.read("aaaaa")).toEqual(EMPTY_DRAFT);
    expect(kept.read("bbbbb")).toEqual(EMPTY_DRAFT);
    expect(kept.read("ccccc")).toEqual(draft);
    kept.clearAll();
    expect(kept.read("ccccc")).toEqual(EMPTY_DRAFT);
  });

  // Words written in the browser come with the story's ID, and the app may have words there already.
  it("gives words kept for a story to its writer, once that loses none of their own", () => {
    const kept = createDrafts(memoryStorage());
    kept.keepForStory("abc12", "From the browser.");
    kept.save(ME, draft);

    kept.takeForStory("abc12", ME);
    expect(kept.read(ME)).toEqual(draft);

    kept.save(ME, { ...EMPTY_DRAFT, replacedDraft: "Mine, before a suggestion." });
    kept.takeForStory("abc12", ME);
    expect(kept.read(ME).text).toBe("");

    kept.clear(ME);
    kept.takeForStory("xyz89", ME);
    expect(kept.read(ME)).toEqual(EMPTY_DRAFT);
    kept.takeForStory("abc12", ME);
    expect(kept.read(ME)).toEqual({ ...EMPTY_DRAFT, text: "From the browser." });

    kept.clear(ME);
    kept.takeForStory("abc12", ME);
    expect(kept.read(ME)).toEqual(EMPTY_DRAFT);
  });

  // A reply can be lost after the Worker has stored the passage. The draft would then invite its
  // writer to add the same words twice.
  describe("clearIfAdded", () => {
    const [opening] = storyView({
      participants: [ME, OTHER],
      holderId: OTHER,
      lastWriterId: OTHER,
    }).passages;
    if (opening === undefined) {
      throw new Error("The story has no opening");
    }
    const added = {
      ...opening,
      id: "c2",
      authorId: userIdOf(ME),
      text: "The gull 👩‍👩‍👧‍👦 blinked.",
    };

    it.each([
      {
        title: "was sent and is in the story",
        sentAfter: "c1",
        passages: [opening, added],
        kept: false,
      },
      { title: "was never sent", sentAfter: null, passages: [opening, added], kept: true },
      {
        title: "was sent and is not in the story",
        sentAfter: "c1",
        passages: [opening],
        kept: true,
      },
      {
        title: "matches only what its writer added before",
        sentAfter: "c2",
        passages: [opening, added],
        kept: true,
      },
      {
        title: "matches only another writer's words",
        sentAfter: "c1",
        passages: [opening, { ...added, authorId: userIdOf(OTHER) }],
        kept: true,
      },
      // A removed passage comes without its text, so the writer's own one stands for the draft.
      {
        title: "was sent, added and then removed",
        sentAfter: "c1",
        passages: [opening, { ...added, text: "", removed: true }],
        kept: false,
      },
      {
        title: "was never sent, beside a removed passage",
        sentAfter: null,
        passages: [opening, { ...added, text: "", removed: true }],
        kept: true,
      },
      {
        title: "was sent, with only another writer's passage removed since",
        sentAfter: "c1",
        passages: [opening, { ...added, authorId: userIdOf(OTHER), text: "", removed: true }],
        kept: true,
      },
      {
        title: "was changed after it was sent",
        sentAfter: "c1",
        passages: [opening, { ...added, text: "The gull" }],
        kept: true,
      },
    ])("on a draft that $title: kept is $kept", ({ sentAfter, passages, kept }) => {
      const view = storyView({ participants: [ME, OTHER], holderId: OTHER, lastWriterId: OTHER });
      const drafts = createDrafts(memoryStorage());
      drafts.save(ME, { ...draft, sentAfter });

      drafts.clearIfAdded({ ...view, passages });

      expect(drafts.read(ME).text).toBe(kept ? draft.text : "");
    });
  });

  // Pins that a tab which never sent the draft forgets it too: another tab added the same words.
  it.each([
    { title: "is new in the story", known: false, kept: false },
    { title: "was in the story already", known: true, kept: true },
  ])("clearIfAdded on words never sent from here whose passage $title", ({ known, kept }) => {
    const view = storyView({ participants: [ME, OTHER], holderId: OTHER, lastWriterId: ME });
    const drafts = createDrafts(memoryStorage());
    const [mine] = view.passages;
    drafts.save(ME, { ...draft, text: ` ${mine?.text ?? ""} ` });

    drafts.clearIfAdded(view, known ? view : { ...view, passages: [] });

    expect(drafts.read(ME).text !== "").toBe(kept);
  });

  it("forgets a sent draft only while it is still the text that was sent", () => {
    const kept = createDrafts(memoryStorage());
    kept.save("aaaaa", draft);

    kept.clearIfStill("aaaaa", "The gull");
    expect(kept.read("aaaaa")).toEqual(draft);
    kept.clearIfStill("aaaaa", draft.text);
    expect(kept.read("aaaaa")).toEqual(EMPTY_DRAFT);
  });

  // Pins that erasing a suggestion does not also erase the words it replaced.
  it("keeps the writer's own words after the suggestion in their place is erased", () => {
    const kept = createDrafts(memoryStorage());
    kept.save("aaaaa", { ...draft, text: " ", replacedDraft: "My own words" });
    expect(kept.read("aaaaa").replacedDraft).toBe("My own words");

    kept.save("aaaaa", { ...draft, text: "", replacedDraft: " " });
    expect(kept.read("aaaaa")).toEqual(EMPTY_DRAFT);
  });

  it("drops an entry it cannot read, and keeps the others", () => {
    const storage = memoryStorage();
    createDrafts(storage).save("aaaaa", draft);
    const stored = storage.read("drafts") ?? "";
    storage.write("drafts", stored.replace("{", '{"bbbbb":{"text":1},'));

    expect(createDrafts(storage).read("bbbbb")).toEqual(EMPTY_DRAFT);
    expect(createDrafts(storage).read("aaaaa")).toEqual(draft);
  });

  it("keeps the writer's own words beside the suggestion that replaced them", () => {
    const storage = memoryStorage();
    createDrafts(storage).save("aaaaa", { ...draft, replacedDraft: "My own words" });

    expect(createDrafts(storage).read("aaaaa").replacedDraft).toBe("My own words");
  });

  it("tells an open page when another tab or a sign-out changed the drafts, and not of its own saves", () => {
    const listeners = new Set<() => void>();
    const kept = createDrafts({
      ...memoryStorage(),
      onChangedElsewhere: (_key, listener) => {
        listeners.add(listener);

        return () => {
          listeners.delete(listener);
        };
      },
    });
    const heard = vi.fn<() => void>();
    const stop = kept.changesElsewhere.subscribe(heard);

    kept.save("aaaaa", draft);
    expect(heard).not.toHaveBeenCalled();
    for (const listener of listeners) {
      listener();
    }
    expect(heard).toHaveBeenCalledOnce();
    kept.clearAll();
    expect(heard).toHaveBeenCalledTimes(2);

    stop();
    expect(listeners).toHaveLength(0);
  });

  it.each(["", "not json", "[1]", '{"aaaaa":{"text":1}}'])("starts afresh from %j", (stored) => {
    const kept = createDrafts(memoryStorage(stored));

    expect(kept.read("aaaaa")).toEqual(EMPTY_DRAFT);
    kept.save("aaaaa", draft);
    expect(kept.read("aaaaa")).toEqual(draft);
  });
});
