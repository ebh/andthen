import { z } from "zod";

import type { StoryView } from "../../shared/api";
import { myUserId } from "../logic/storyRules";
import { deviceStorage } from "../platform/platformDeviceStorage";
import { createStore, type Store } from "./store";

const draftSchema = z.object({
  text: z.string(),
  startsParagraph: z.boolean(),
  // The story's last passage when the draft was last sent, so a lost reply can be told from a failure.
  sentAfter: z.string().nullable(),
  // The writer's own words, once a suggestion has taken their place.
  replacedDraft: z.string().nullable().optional(),
});

export type Draft = z.infer<typeof draftSchema>;

export interface DeviceStorage {
  read: (key: string) => string | null;
  write: (key: string, value: string) => void;
  /** Hears another tab change `key`. Absent where only one page can hold the storage. */
  onChangedElsewhere?: (key: string, listener: () => void) => () => void;
}

export interface Drafts {
  read: (participantId: string) => Draft;
  save: (participantId: string, draft: Draft) => void;
  clear: (participantId: string) => void;
  /** Keeps a draft that has changed since `text` was sent, on this page or in another tab. */
  clearIfStill: (participantId: string, text: string) => void;
  /** `before` is the story as last shown here, or null when this is the first time. */
  clearIfAdded: (view: StoryView, before?: StoryView | null) => void;
  /** Keeps words for a story before the writer's participant in it is known. */
  keepForStory: (storyId: string, text: string) => void;
  /** Makes those words the writer's draft, once they have none of their own to lose. */
  takeForStory: (storyId: string, participantId: string) => void;
  clearAll: () => void;
  /** Goes up when another tab or `clearAll` changes the drafts, so an open page must read its own again. */
  changesElsewhere: Store<number>;
}

export const EMPTY_DRAFT: Draft = { text: "", startsParagraph: false, sentAfter: null };

const KEY = "drafts";

const storedSchema = z.record(z.string(), z.unknown()).catch({});

/**
 * Keeps each draft under the participant who wrote it. That ID belongs to one person in one story,
 * so nobody else who uses the device is shown the draft, and its writer still finds it when they
 * sign in again after their session ended.
 */
export function createDrafts(storage: DeviceStorage): Drafts {
  const changes = createStore(0, () => storage.onChangedElsewhere?.(KEY, noteChange) ?? doNothing);

  function noteChange(): void {
    changes.update((count) => count + 1);
  }

  // Another tab may have saved a draft since the last read.
  function readAll(): Map<string, Draft> {
    const stored = storage.read(KEY);
    const entries = stored === null ? {} : storedSchema.parse(parseJson(stored));

    return new Map(
      Object.entries(entries).flatMap(([participantId, entry]) => {
        const draft = draftSchema.safeParse(entry);

        return draft.success ? [[participantId, draft.data]] : [];
      }),
    );
  }

  function writeAll(all: ReadonlyMap<string, Draft>): void {
    storage.write(KEY, JSON.stringify(Object.fromEntries(all)));
  }

  function read(participantId: string): Draft {
    return readAll().get(participantId) ?? EMPTY_DRAFT;
  }

  function clear(participantId: string): void {
    const all = readAll();
    all.delete(participantId);
    writeAll(all);
  }

  return {
    read,
    save(participantId, draft) {
      if (isBlank(draft.text) && isBlank(draft.replacedDraft)) {
        clear(participantId);
      } else {
        writeAll(readAll().set(participantId, draft));
      }
    },
    clear,
    clearIfStill(participantId, text) {
      if (read(participantId).text === text) {
        clear(participantId);
      }
    },
    clearIfAdded(view, before = null) {
      if (wasAdded(read(view.me), view, before)) {
        clear(view.me);
      }
    },
    keepForStory(storyId, text) {
      writeAll(readAll().set(storyKey(storyId), { ...EMPTY_DRAFT, text }));
    },
    takeForStory(storyId, participantId) {
      const kept = read(storyKey(storyId));
      const own = read(participantId);
      if (!isBlank(kept.text) && isBlank(own.text) && isBlank(own.replacedDraft)) {
        const all = readAll().set(participantId, kept);
        all.delete(storyKey(storyId));
        writeAll(all);
      }
    },
    clearAll() {
      storage.write(KEY, "{}");
      noteChange();
    },
    changesElsewhere: { subscribe: changes.subscribe, getSnapshot: changes.getSnapshot },
  };
}

/**
 * Whether the story holds the draft already: it was sent from here and only the reply was lost, or
 * the passage is new since `before`, so the same person added it from another tab or device.
 */
export function wasAdded(
  { text, sentAfter }: Draft,
  view: StoryView,
  before: StoryView | null,
): boolean {
  const me = myUserId(view);
  const lastBeforeSend = view.passages.findIndex(({ id }) => id === sentAfter);
  const known = before === null ? null : new Set(before.passages.map(({ id }) => id));

  return view.passages.some((passage, index) => {
    const sentSince = lastBeforeSend !== -1 && index > lastBeforeSend;
    const isNew = known !== null && !known.has(passage.id);
    // A removed passage comes without its text, and must not come back as a draft to add again.
    const holdsDraft =
      passage.removed === true ? sentSince : passage.text === text.trim() && (sentSince || isNew);

    return passage.authorId === me && holdsDraft;
  });
}

// A participant ID has no colon.
function storyKey(storyId: string): string {
  return `story:${storyId}`;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isBlank(text: string | null | undefined): boolean {
  return (text ?? "").trim() === "";
}

function doNothing(): void {}

export const drafts = createDrafts(deviceStorage);
