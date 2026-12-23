import { describe, expect, it } from "vitest";

import {
  BLOCKS_LOADING,
  blockIdFor,
  blockRequest,
  hiddenReason,
  blocksAnswered,
  isBlockPending,
  isObscured,
  isOpeningObscured,
  isRevealKey,
  isRevealed,
  nextBlocksLoad,
  revealFor,
  unvouchedAuthors,
} from "./blocks";

describe("blockIdFor", () => {
  const blocks = [
    { id: "b1", blockedUserId: "u2" },
    { id: "b2", blockedUserId: "u3" },
  ];

  it.each([
    { title: "finds the block on a user", given: blocks, userId: "u3", expected: "b2" },
    { title: "is null for a user with no block", given: blocks, userId: "u9", expected: null },
    { title: "is null for no blocks at all", given: [], userId: "u2", expected: null },
  ])("$title", ({ given, userId, expected }) => {
    expect(blockIdFor(given, userId)).toBe(expected);
  });
});

describe("hiddenReason", () => {
  // Pins that a block is claimed only on the word of a list that has loaded: one that failed to load
  // after an unblock still holds the block.
  it.each([
    { status: "ready", blockId: "b1", expected: "blocked" },
    { status: "ready", blockId: null, expected: "blocksUnknown" },
    { status: "failed", blockId: "b1", expected: "blocksUnknown" },
    { status: "loading", blockId: null, expected: "blocksUnknown" },
  ] as const)("is $expected for $status and block $blockId", ({ status, blockId, expected }) => {
    expect(hiddenReason(status, blockId)).toBe(expected);
  });
});

describe("isObscured", () => {
  it.each([
    {
      title: "shows an author the user has not blocked",
      status: "ready",
      blockId: null,
      own: false,
      vouched: true,
      expected: false,
    },
    {
      title: "hides an author the list was not fetched after, even if the list is ready",
      status: "ready",
      blockId: null,
      own: false,
      vouched: false,
      expected: true,
    },
    {
      title: "hides a blocked author",
      status: "ready",
      blockId: "b1",
      own: false,
      vouched: true,
      expected: true,
    },
    {
      title: "hides everyone else while the list loads",
      status: "loading",
      blockId: null,
      own: false,
      vouched: true,
      expected: true,
    },
    {
      title: "hides everyone else when the list failed",
      status: "failed",
      blockId: null,
      own: false,
      vouched: true,
      expected: true,
    },
    {
      title: "never hides the user's own passage",
      status: "loading",
      blockId: null,
      own: true,
      vouched: false,
      expected: false,
    },
  ] as const)("$title", ({ status, blockId, own, vouched, expected }) => {
    expect(isObscured(status, blockId, own, vouched)).toBe(expected);
  });
});

describe("isBlockPending", () => {
  it.each([
    { status: "loading", blockId: null, expected: true },
    { status: "ready", blockId: null, expected: true },
    { status: "ready", blockId: "b1", expected: false },
    // A list that failed after an unblock still holds the block, and says nothing while it reloads.
    { status: "loading", blockId: "b1", expected: true },
    { status: "failed", blockId: null, expected: false },
  ] as const)("is $expected for $status and block $blockId", ({ status, blockId, expected }) => {
    expect(isBlockPending(status, blockId)).toBe(expected);
  });
});

const vouchesForAllButU3 = (userId: string): boolean => userId !== "u3";

describe("blocksAnswered", () => {
  it.each([
    { title: "waits for the list to load", status: "loading", authors: ["u1"], expected: false },
    {
      title: "waits until every author is vouched for",
      status: "ready",
      authors: ["u1", "u3"],
      expected: false,
    },
    {
      title: "is true once every author is vouched for",
      status: "ready",
      authors: ["u1", "u2"],
      expected: true,
    },
    {
      title: "stops waiting for a list that failed",
      status: "failed",
      authors: ["u3"],
      expected: true,
    },
    {
      title: "waits for a list that failed and is loading again",
      status: "failed",
      reloading: true,
      authors: ["u3"],
      expected: false,
    },
    {
      title: "does not wait when the page shows nobody but the reader",
      status: "loading",
      authors: [],
      expected: true,
    },
  ] as const)("$title", ({ status, authors, expected, ...load }) => {
    const reloading = "reloading" in load;

    expect(blocksAnswered({ status, reloading, vouchesFor: vouchesForAllButU3 }, authors)).toBe(
      expected,
    );
  });
});

describe("isOpeningObscured", () => {
  const blocks = {
    status: "ready" as const,
    blockIdFor: (userId: string) => (userId === "u2" ? "b1" : null),
    vouchesFor: (userId: string) => userId !== "u7",
  };

  it.each([
    {
      title: "shows an opening by an author who is not blocked",
      blocks,
      authorId: "u3",
      expected: false,
    },
    { title: "hides an opening by a blocked author", blocks, authorId: "u2", expected: true },
    {
      title: "hides an opening while the list loads",
      blocks: { ...blocks, status: "loading" as const },
      authorId: "u3",
      expected: true,
    },
    {
      title: "hides an opening by an author the list was not fetched after",
      blocks,
      authorId: "u7",
      expected: true,
    },
    {
      title: "hides an opening whose author is unknown, even when the list is ready",
      blocks,
      authorId: undefined,
      expected: true,
    },
  ])("$title", ({ blocks: given, authorId, expected }) => {
    expect(isOpeningObscured(given, authorId, false)).toBe(expected);
  });

  // Pins that a writer is never told their own opening is hidden, whatever happened to the list.
  it.each([
    { status: "failed", authorId: "u1" },
    { status: "loading", authorId: "u1" },
    { status: "failed", authorId: undefined },
  ] as const)("shows the reader's own opening when the list is $status", ({ status, authorId }) => {
    expect(isOpeningObscured({ ...blocks, status }, authorId, true)).toBe(false);
  });
});

describe("isRevealed", () => {
  it.each([
    { title: "after a reload finds the same block", at: "b1", now: "b1", expected: true },
    { title: "while the block is a new one", at: "b1", now: "b2", expected: false },
    { title: "once the block is gone", at: "b1", now: null, expected: false },
    { title: "while no block is known, as before", at: null, now: null, expected: true },
    { title: "once a block turns up", at: null, now: "b1", expected: false },
  ])("$title: $expected", ({ at, now, expected }) => {
    expect(isRevealed(new Map([["c1", at]]), "c1", now)).toBe(expected);
  });

  it("is false for a passage nobody pressed", () => {
    expect(isRevealed(new Map(), "c1", null)).toBe(false);
  });
});

describe("revealFor", () => {
  const shown = { blockId: "b1", shown: true };

  it.each([
    {
      title: "keeps a reveal when a reload finds the same block",
      reveal: shown,
      blockId: "b1",
      expected: shown,
    },
    {
      title: "hides again when the block is a new one",
      reveal: shown,
      blockId: "b2",
      expected: { blockId: "b2", shown: false },
    },
    {
      title: "hides again when the block is gone",
      reveal: shown,
      blockId: null,
      expected: { blockId: null, shown: false },
    },
  ])("$title", ({ reveal, blockId, expected }) => {
    expect(revealFor(reveal, blockId)).toEqual(expected);
  });

  it("returns the same object when nothing changed", () => {
    expect(revealFor(shown, "b1")).toBe(shown);
  });
});

describe("nextBlocksLoad", () => {
  const known = { status: "ready" as const, blocks: [{ id: "b1", blockedUserId: "u2" }] };
  const offline = { ok: false as const, failure: { type: "network" as const } };

  it.each([
    {
      title: "is ready with the list that arrived",
      previous: BLOCKS_LOADING,
      result: { ok: true as const, value: { blocks: known.blocks } },
      expected: known,
    },
    {
      title: "replaces the old list with the one that arrived",
      previous: known,
      result: { ok: true as const, value: { blocks: [] } },
      expected: { status: "ready", blocks: [] },
    },
    {
      title: "keeps the old list but is failed when a reload does not arrive",
      previous: known,
      result: offline,
      expected: { status: "failed", blocks: known.blocks },
    },
    {
      title: "is failed with no list when the first load does not arrive",
      previous: BLOCKS_LOADING,
      result: offline,
      expected: { status: "failed", blocks: [] },
    },
  ])("$title", ({ previous, result, expected }) => {
    expect(nextBlocksLoad(previous, result)).toEqual(expected);
  });
});

describe("blockRequest", () => {
  const blocks = [{ id: "b1", blockedUserId: "u2" }];
  const calls = {
    blockUser: (request: { blockedUserId: string }) => `block ${request.blockedUserId}`,
    unblockUser: (blockId: string) => `unblock ${blockId}`,
  };

  it.each([
    { title: "blocks a user", action: "block", userId: "u3", expected: "block u3" },
    { title: "blocks again a blocked user", action: "block", userId: "u2", expected: "block u2" },
    {
      title: "unblocks by the block's ID",
      action: "unblock",
      userId: "u2",
      expected: "unblock b1",
    },
    {
      title: "sends nothing to unblock a user who is not blocked",
      action: "unblock",
      userId: "u3",
      expected: null,
    },
  ] as const)("$title", ({ action, userId, expected }) => {
    const request = blockRequest(action, blocks, userId, calls);

    expect(request === null ? null : request()).toBe(expected);
  });
});

describe("isRevealKey", () => {
  it.each([
    { title: "shows on Enter", key: "Enter", expected: true },
    { title: "shows on Space", key: " ", expected: true },
    { title: "does not show on another key", key: "a", expected: false },
  ])("$title", ({ key, expected }) => {
    expect(isRevealKey(key)).toBe(expected);
  });
});

describe("unvouchedAuthors", () => {
  it.each([
    {
      title: "keeps the authors no list vouched for",
      vouched: ["u1"],
      shown: ["u1", "u2"],
      expected: ["u2"],
    },
    {
      title: "is empty when every author is vouched for",
      vouched: ["u1", "u2"],
      shown: ["u2"],
      expected: [],
    },
    { title: "is empty when no author is shown", vouched: [], shown: [], expected: [] },
  ])("$title", ({ vouched, shown, expected }) => {
    expect(unvouchedAuthors(new Set(vouched), shown)).toEqual(expected);
  });
});
