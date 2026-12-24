# Persisting turn state

`src/shared/turnOrder.ts` decides whose turn it is. It never reads the clock or storage. These rules keep D1 and the turn rules in step.

## The guard

- Load the `stories` row and the participants' positions. Pass that state, as loaded, to `afterContribution`, `skip`, `onJoin`, `onRejoin` or `onLeave`, with the server's `now`. A join or rejoin takes the new position from the caller: `LoadedStory.nextPosition`, one past every position ever held, so it never reuses a leaver's.
- The action resolves expiry itself and compares the client's `turnVersion` with the **resolved** version. A mismatch is `stale_turn` (409).
- Persist the returned state with `WHERE id = ? AND turn_version = <loaded version>`. Use the version you **loaded**, not the one in the returned state. `meta.changes = 0` means another write won: answer 409.
- After k elapsed windows, the client's version is the loaded version plus k. The returned state carries loaded + k + 1.
- Persisting a partly resolved expiry is safe. Resolving at t1 and then at t2 gives the same state as resolving once at t2.

## Reads

- Build the story view from `resolveTurn(loaded, now).state`, never the raw row. The raw row shows the old holder and a past `endsAt` once a turn has expired, and the client's timer would fire at once.
- Reads write nothing.

## Every change bumps the version

Each passage, skip, expired window, join, rejoin and leave adds one to `turn_version`. A save of a participant's last read passage is not turn state and adds nothing. A join to a waiting story also starts the turn, but the version still goes up once. So any action that loaded the participant list before a join or leave fails the guard. That includes a passage the holder was typing, so the composer must keep its text when it gets a 409.

## A send whose answer never comes

The page stops waiting for a passage after `STORY_WAIT_LIMIT_MS` (`src/client/services/requestLimit.ts`), but the server may still add it. Sending it again is safe, whatever version the page then shows:

- **The same version.** Both sends name it, and the guard lets one of them through.
- **A later version, and the first send landed.** The story and its version are read together, so the view holds the passage and the page clears the matching draft (`wasAdded` in `src/client/services/drafts.ts`).
- **A later version, and the first send did not land.** A join, a skip or an expired turn raised it. The first send names a version that has gone, so it can no longer land.

## Out of scope

- **Invisible text:** passages and names made only of zero-width or filler characters (e.g. U+200B, U+3164) pass validation. `trim()` doesn't remove them, and each counts as a grapheme.
