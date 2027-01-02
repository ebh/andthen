# Persisting turn state

`src/shared/turnOrder.ts` decides whose turn it is, and `src/shared/reservedTurn.ts` what someone with a reserved turn can do. Neither reads the clock or storage. These rules keep D1 and the turn rules in step.

## The guard

- Load the `stories` row and the participants' positions. Pass that state, as loaded, to a function of `turnOrder.ts` or `reservedTurn.ts`, such as `afterContribution` or `onWriting`, with the server's `now`. A join or rejoin takes the new position from the caller: `LoadedStory.nextPosition`, one past every position ever held or reserved, so it never reuses one.
- The action resolves expiry itself and compares the client's `turnVersion` with the **resolved** version. A mismatch is `stale_turn` (409).
- Persist the returned state with `WHERE id = ? AND turn_version = <loaded version>`. Use the version you **loaded**, not the one in the returned state. `meta.changes = 0` means another write won: answer 409.
- After k elapsed windows, the client's version is the loaded version plus k. The returned state carries loaded + k + 1.
- Persisting a partly resolved expiry is safe. Resolving at t1 and then at t2 gives the same state as resolving once at t2.

## Reads

- Build the story view from `resolveTurn(loaded, now).state`, never the raw row. The raw row shows the old holder and a past `endsAt` once a turn has expired, and the client's timer would fire at once.
- Reads write nothing.

## Every change that moves the turn bumps the version

Each passage, skip, expired window, join, rejoin, leave and change to a reserved turn adds one to `turn_version`, except what an empty box does once somebody holds the turn (see "A reserved turn"). So does a merge, in each story where it changes who wrote last or who reserved the turn. A save of a participant's last read passage, or of whether the turn holder is writing, is not turn state and adds nothing. A join to a waiting story also starts the turn, but the version still goes up once. So any action that loaded the participant list before a join or leave fails the guard. That includes a passage the holder was typing, so the composer must keep its text when it gets a 409.

## A reserved turn

- **Once somebody holds the turn, the reserver's box is not turn state.** Emptying it, filling it and losing the reservation to an empty box keep the version, so they never refuse the holder's passage or a join. The version therefore doesn't guard `reserved_emptied_at`. Only the reserver's own write sets it. The box's write, and the alarm's, also test the value they loaded. Other writes don't, so a join, skip or leave that loaded an empty box just before its time ran out can end a reservation that the reserver refilled in between. We accept that: the turn stays with its holder.
- **A reservation ends on its own, like a turn window.** `nextTurnChangeAt` gives the one moment when the state next changes, and both `resolveTurn` and the room's alarm go by it. A new rule about time goes there, or a read and the alarm disagree.
- **When the next writer's turn starts, the reservation stays beside it.** The stored turn is then an ordinary one, which an older client and an older Worker understand.
- **Three things make a stored reservation void:** no user, a turn that started at any other time than the reservation ran out, and a participant who has its position. An older Worker causes the last two, because it doesn't clear the columns.
- **Someone who reserves the turn has no participant,** so whatever takes a user out of their stories also gives up their reservations.

## A send whose answer never comes

The page stops waiting for a passage after `STORY_WAIT_LIMIT_MS` (`src/client/services/requestLimit.ts`), but the server may still add it.

A send with a `requestId` is looked up before the turn is weighed, and after the story is read, so that a twin which landed before that read is found. Finding it answers as the first did and tells the room again, as the first may have failed before it could, but pushes nobody. It is looked up once more before a newcomer is refused for an old `lastPassageId`, as the newer passage may be their own. The ID is stored on the passage, unique for its author, so two copies can't both land.

A send without one is still safe to repeat, whatever version the page then shows:

- **The same version.** Both sends name it, and the guard lets one of them through.
- **A later version, and the first send landed.** The story and its version are read together, so the view holds the passage and the page clears the matching draft (`wasAdded` in `src/client/services/drafts.ts`).
- **A later version, and the first send did not land.** A join, a skip or an expired turn raised it. The first send names a version that has gone, so it can no longer land.
