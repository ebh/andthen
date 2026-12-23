import type { BlocksResponse } from "../../shared/api";
import type { ApiResult } from "../api/api";

/**
 * Where the user's list of blocks stands. `failed` means the last load did not arrive, so who is
 * blocked is unknown.
 */
export type BlocksStatus = "loading" | "ready" | "failed";

/** `blocksUnknown` covers a list that is loading, failed, or was fetched before the author was shown. */
export type HiddenReason = "blocked" | "blocksUnknown" | "authorUnknown";

export type BlockAction = "block" | "unblock";

/** How a press on Block or Unblock went. */
export type BlockChange =
  | { type: "done" }
  | { type: "ignored" }
  | { type: "failed"; error: string };

export type Block = BlocksResponse["blocks"][number];

/** The user's blocks and whether they are known. */
export interface BlocksLoad {
  status: BlocksStatus;
  blocks: readonly Block[];
}

/** Whether the user pressed a stand-in to show a blocked author's passage, and for which block. */
export interface Reveal {
  blockId: string | null;
  shown: boolean;
}

/** The API calls a change can make. Passed in so a test can fake them. */
export interface BlockCalls<Blocked, Unblocked> {
  blockUser: (request: { blockedUserId: string }) => Blocked;
  unblockUser: (blockId: string) => Unblocked;
}

/** What the list is before its first load, and after a sign-out drops the previous account's. */
export const BLOCKS_LOADING: BlocksLoad = { status: "loading", blocks: [] };

/**
 * The load after a reload's reply. A failed reload keeps the old list for lookups but is not
 * ready: after a Block, the old list does not hold the new block, so nothing may be shown on its
 * word.
 */
export function nextBlocksLoad(
  previous: BlocksLoad,
  result: ApiResult<BlocksResponse>,
): BlocksLoad {
  if (result.ok) {
    return { status: "ready", blocks: result.value.blocks };
  }

  return { status: "failed", blocks: previous.blocks };
}

/**
 * The call that carries out a Block or Unblock of `userId`, or null when there is nothing to send:
 * an Unblock of a user the user does not block.
 */
export function blockRequest<Blocked, Unblocked>(
  action: BlockAction,
  blocks: readonly Block[],
  userId: string,
  calls: BlockCalls<Blocked, Unblocked>,
): (() => Blocked | Unblocked) | null {
  if (action === "block") {
    return () => calls.blockUser({ blockedUserId: userId });
  }

  const blockId = blockIdFor(blocks, userId);

  return blockId === null ? null : () => calls.unblockUser(blockId);
}

export function blockIdFor(blocks: readonly Block[], userId: string): string | null {
  return blocks.find((block) => block.blockedUserId === userId)?.id ?? null;
}

/**
 * The reveal after the passage's author block is looked up again. A new block, or none, hides the
 * passage again; a reload that keeps the same block keeps the reveal. Returns `reveal` itself when
 * nothing changed, so it is safe to store without a render loop.
 */
export function revealFor(reveal: Reveal, blockId: string | null): Reveal {
  return reveal.blockId === blockId ? reveal : { blockId, shown: false };
}

/** The passages the user chose to see, each with the block on its author at the time. */
export type RevealedPassages = ReadonlyMap<string, string | null>;

/** A reveal lasts until the author's block changes, such as when a list that failed arrives. */
export function isRevealed(
  revealed: RevealedPassages,
  passageId: string,
  blockId: string | null,
): boolean {
  return revealed.get(passageId) === blockId;
}

/** Whether this `KeyboardEvent.key` shows a stand-in, as it would press a button. */
export function isRevealKey(key: string): boolean {
  return key === "Enter" || key === " ";
}

/**
 * Whether an opening is shown as an obscured stand-in. An opening whose author is unknown, because
 * an older Worker sent no `openingAuthorId`, is obscured too: the page cannot tell whether it is
 * blocked, so it fails closed.
 */
export function isOpeningObscured(
  blocks: {
    status: BlocksStatus;
    blockIdFor: (userId: string) => string | null;
    vouchesFor: (userId: string) => boolean;
  },
  openingAuthorId: string | undefined,
  openingIsMine: boolean,
): boolean {
  if (openingAuthorId === undefined) {
    return !openingIsMine;
  }

  return isObscured(
    blocks.status,
    blocks.blockIdFor(openingAuthorId),
    openingIsMine,
    blocks.vouchesFor(openingAuthorId),
  );
}

/**
 * Whether a passage by this author is shown as an obscured stand-in. It fails closed: until the
 * list has loaded, and until it has been loaded again after the page first showed this author,
 * nobody else's passage is shown, so a blocked author's text never flashes. The user's own
 * passages are never hidden, because no one blocks themselves.
 *
 * `vouched` is whether the list was fetched after the page first showed the author. A merge can
 * change a blocked author's user ID, and the list held before it names the old ID.
 */
export function isObscured(
  status: BlocksStatus,
  blockId: string | null,
  authorIsUser: boolean,
  vouched: boolean,
): boolean {
  if (authorIsUser) {
    return false;
  }

  return status !== "ready" || !vouched || blockId !== null;
}

/** Whether an answer about this author is still on its way. */
export function isBlockPending(status: BlocksStatus, blockId: string | null): boolean {
  return status === "loading" || (status === "ready" && blockId === null);
}

/**
 * Whether the page knows all it will learn for now about the authors it shows, the reader left out:
 * the list has vouched for each of them, or it failed to load and is not loading again. Until then a
 * page can only hide them all, so it waits.
 */
export function blocksAnswered(
  blocks: { status: BlocksStatus; reloading: boolean; vouchesFor: (userId: string) => boolean },
  otherAuthorIds: readonly string[],
): boolean {
  return (
    otherAuthorIds.length === 0 ||
    (blocks.status === "failed" && !blocks.reloading) ||
    (blocks.status === "ready" && otherAuthorIds.every(blocks.vouchesFor))
  );
}

/** The authors among `userIds` that no list fetched since the page first showed them has vouched for. */
export function unvouchedAuthors(
  vouched: ReadonlySet<string>,
  userIds: readonly string[],
): string[] {
  return userIds.filter((userId) => !vouched.has(userId));
}

/** A list that is not `ready` may still hold a block the user has undone, so it proves nothing. */
export function hiddenReason(
  status: BlocksStatus,
  blockId: string | null,
): Exclude<HiddenReason, "authorUnknown"> {
  return status === "ready" && blockId !== null ? "blocked" : "blocksUnknown";
}
