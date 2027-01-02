# Story API

What the routes promise, and the choices behind them that no single file shows. Request and response shapes are in `src/shared/api.ts`, the rules for adding a route in `.claude/rules/api.md`, and how turn state is saved in `docs/turn-persistence.md`.

## Routes

"Participant" means a caller who is in the story and has not left it. "Creates the user" means the route makes a user for a caller who has none, and gives an anonymous browser its cookie.

| Route                                                    | Success                                            | Who may call it, and what to know                                                                                                                                                       |
| -------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/stories`                                       | 200 `{stories, nextCursor}`                        | Anyone; no user gets an empty list. See "Your stories".                                                                                                                                 |
| `POST /api/stories`                                      | 201 `{storyId}`                                    | Anyone who has accepted the terms of service, or sends them. Safe to repeat with a `requestId`. See "Display names", "Legal document acceptances" and "Sending again".                  |
| `GET /api/stories/:storyId`                              | 200 `StoryView`                                    | Participant.                                                                                                                                                                            |
| `POST /api/stories/:storyId/participants`                | 201 `{participantId}`                              | Anyone not yet in the story who has accepted the terms of service, or sends them. See "Joining, leaving and rejoining".                                                                 |
| `POST /api/stories/:storyId/passages`                    | 201 `{passageId}`, and `participantId` with `join` | Turn holder, or with `join` the reserver or a newcomer to a waiting story, who has accepted the terms of service or sends them. Safe to repeat with a `requestId`. See "Sending again". |
| `POST /api/stories/:storyId/reports`                     | 201 `{reportId}`, or 200 for a repeat              | A participant. 404 for a passage not in the story or removed, 400 for their own, 429 past the suggestion limit. See "Reports".                                                          |
| `PUT /api/stories/:storyId/last-read-passage`            | 204                                                | Participant. Only moves forward; a passage no further on still answers 204. A passage of another story is 404.                                                                          |
| `PUT /api/stories/:storyId/writing`                      | 204                                                | A user who holds the turn, or has it reserved or can; 404 when the caller is none. Safe to repeat. See "Reserved turns".                                                                |
| `POST /api/stories/:storyId/skip`                        | 204                                                | Participant who does not hold the turn.                                                                                                                                                 |
| `POST /api/stories/:storyId/leave`                       | 204                                                | Participant.                                                                                                                                                                            |
| `POST /api/stories/:storyId/rejoin`                      | 204                                                | A user who left the story and has accepted the terms of service. See "Joining, leaving and rejoining".                                                                                  |
| `POST /api/stories/:storyId/suggestions`                 | 200 `{suggestions: [s, …]}`                        | Turn holder who has given suggestion consent. The body is ignored. See "Suggestions".                                                                                                   |
| `GET /api/stories/:storyId/live`                         | 101 (WebSocket)                                    | Anyone. See "Live updates".                                                                                                                                                             |
| `GET /api/users/me`                                      | 200 `MeResponse`                                   | Anyone; no user gets a null name and every `per-user` document as missing. `holdsData` says `DELETE` has work.                                                                          |
| `PUT /api/users/me`                                      | 204                                                | Anyone. Creates the user. An empty body. Safe to repeat.                                                                                                                                |
| `PATCH /api/users/me`                                    | 200 `RenameResponse`                               | Any user; 404 when the caller is none. Changes the default name, and stories if asked. See "Display names".                                                                             |
| `DELETE /api/users/me`                                   | 204                                                | Anyone, and a caller who is no user gets 204 too. Safe to repeat. See "Deleting data".                                                                                                  |
| `PUT /api/users/me/account`                              | 204                                                | A session token is required. See "Accounts".                                                                                                                                            |
| `POST /api/users/me/legal-document-acceptances`          | 201 `{legalDocumentAcceptanceId}`                  | Anyone. Creates the user. See "Legal document acceptances".                                                                                                                             |
| `PUT /api/users/me/suggestion-consent`                   | 204                                                | Any user; 404 when the caller is none. An empty body. Safe to repeat.                                                                                                                   |
| `DELETE /api/users/me/suggestion-consent`                | 204                                                | Any user; 404 when the caller is none. Safe to repeat.                                                                                                                                  |
| `GET /api/users/me/blocks`                               | 200 `{blocks: [{id, blockedUserId}]}`              | Anyone; no user gets an empty list. See "Blocking".                                                                                                                                     |
| `POST /api/users/me/blocks`                              | 201 `{blockId}`, or 200 for a repeat               | Any user. 404 when the caller is no user, or `blockedUserId` is none or a deleted one.                                                                                                  |
| `DELETE /api/users/me/blocks/:blockId`                   | 204                                                | The user who holds the block; anyone else gets 404.                                                                                                                                     |
| `GET /api/vapid-public-key`                              | 200 `{publicKey}`                                  | Anyone.                                                                                                                                                                                 |
| `PUT /api/push-subscriptions/:pushSubscriptionId`        | 204                                                | Anyone. The ID is the hash of the body's endpoint. See "Push".                                                                                                                          |
| `DELETE /api/push-subscriptions/:pushSubscriptionId`     | 204                                                | Anyone. Removes only the caller's own, and answers 204 when there is none.                                                                                                              |
| `PUT /api/store-app-push-tokens/:storeAppPushTokenId`    | 204                                                | Anyone. The ID is the hash of the body's token. See "Push".                                                                                                                             |
| `DELETE /api/store-app-push-tokens/:storeAppPushTokenId` | 204                                                | Anyone. Removes only the caller's own, and answers 204 when there is none.                                                                                                              |
| `GET /api/health`                                        | 200 `{status: "ok"}`                               | Anyone, at any API level. Runs one D1 query.                                                                                                                                            |
| `GET /api/reports`                                       | 200 `{reports, nextCursor}`                        | The owner. Open reports, oldest first. See "Moderation".                                                                                                                                |
| `POST /api/reports/:reportId/close`                      | 204                                                | The owner. Safe to repeat.                                                                                                                                                              |
| `POST /api/passages/:passageId/remove`                   | 200 `{authorId}`                                   | The owner. Safe to repeat. Closes the open reports of the passage.                                                                                                                      |
| `POST /api/passages/:passageId/restore`                  | 204                                                | The owner. Safe to repeat. 409 `author_deleted` when the author deleted their data.                                                                                                     |
| `POST /api/users/:userId/suspend`                        | 204                                                | The owner. Safe to repeat. 409 when it couldn’t finish taking them out of their stories.                                                                                                |
| `POST /api/users/:userId/unsuspend`                      | 204                                                | The owner. Safe to repeat.                                                                                                                                                              |

The `Location` of a participant, a passage, a block, a report or a legal document acceptance names a path with no `GET` route.

## Errors

An error body is `{error: <code>}`, and `ERROR_STATUS` in `src/worker/http/http.ts` gives each code its one status. Three carry more, so that the page needs no second request: `left_story` has what it takes to offer the way back, including the copyright terms still to accept, and `not_participant` from `GET /api/stories/:storyId` has the opening passage, its author's user ID and the names of the writers who have not left. Both refusals of that `GET` also say how far the story has got: `passageCount`, `lastPassageId` and `turn`, which names writers where the story view has IDs. No refusal holds a passage after the opening or says who reserved a turn. `text_not_allowed` from a create or a join has `field`, the text the content filter refused. From any other route, `not_participant` and `text_not_allowed` are the code alone. A live request without `Upgrade: websocket` is a 426 in plain text, not `client_outdated`.

A write to a story is checked in this order, and the first failure answers:

1. API level: 400 malformed, 426 too low
2. `Origin` or a credential header: 403
3. `Content-Type`, or no body on a `DELETE`: 400
4. body size: 413
5. the ID's shape: 404
6. JSON and shape: 400
7. the story exists: 404
8. the caller is not suspended: 403 `user_suspended`, then is a participant: 403
9. the legal document acceptances: 403 `legal_document_acceptance_missing` (the terms of service first, then the copyright terms)
10. content: 400
11. turn rules: 403 or 409
12. the guarded write: 409

Steps 1 to 4 run before every mutating route. Where the other routes differ:

- **The user is resolved where the route first needs them,** which is step 8 on most story routes and before the body on `PUT /api/users/me/account`. That is when a rejected session token answers 401 and a malformed `X-Device-Token` 400.
- **The two push `PUT`s check the body first,** and an ID that is not the hash of what the body holds is 400, not 404.
- **Starting a story, joining, rejoining and adding a passage are the only writes with step 9.** A request with no user has accepted nothing, so none of them creates a user. A rejoin checks after `not_participant`, `already_joined` and `story_full`.
- **A join checks that a display name was sent when one is needed, and is valid, before it looks at who is in the story.**

Two answers look like mistakes and are not:

- **A malformed body is 400 even for a story that doesn't exist,** because the body is parsed before the story is looked up.
- **A story that waits answers a passage that names the current turn with 403 `not_your_turn` and a skip with 409 `stale_turn`.** Nobody holds the turn, so the writer has none; the skipper's page showed a turn that is gone.

Two answers tell a stranger something, and both are accepted. An unknown story is 404 and one you aren't in is 403, so a story's existence can be probed ("Accepted risks" in `docs/deployment.md`). `name_taken` tells someone with the invite link that a writer of that name is in the story, or was.

## Identity

A request is identified in one of three ways, tried in this order. The first that is present decides alone, so a bad credential never falls through to the next. `PUT /api/users/me/account` and `DELETE /api/users/me` read two: the session token for the account, and the device token for the user this device had while signed out (the device user).

1. **A session token,** as `Authorization: Bearer <token>`. A signed-in client sends it on every call. A token that is rejected is 401, never an anonymous request, so a signed-in request can't quietly act as another user.
2. **A device token in `X-Device-Token`,** from a store app. The phone makes it, so the first request already carries one. The cookie is ignored, because a native HTTP client may keep a cookie store of its own, and no `Set-Cookie` is sent.
3. **A device token in the cookie,** from a browser. The Worker issues it on the first write that creates a user. `__Host-andthen_bt` needs HTTPS. Only `http://localhost` gets a plain `andthen_bt`, so local work on `127.0.0.1` or a LAN address loses its cookie in some browsers.

**A session token is tied to an origin by its `azp` claim,** which must equal the request's own origin. Clerk leaves `azp` out of tokens for native apps, so a token without one is accepted only beside a well-formed `X-Device-Token`. The check stops a token issued for another site or environment from being used here. It does not stop a stolen one: a client that is not a browser and holds either kind can use it until it expires. A page on another site can't, because it can't add the headers.

**A token is verified with Clerk's public key and no network call,** so the Worker does not depend on Clerk being up, and a revoked session keeps working until its token expires, about a minute later.

## Guards

- **An `Origin` that is present must be the request's own,** whatever else the request carries. This holds for every mutating request and for the live upgrade, which is a `GET`.
- **A missing `Origin` passes only with a credential in a header** (or, on an upgrade, in the subprotocols). A cookie does not count.
- **Why this stops cross-site request forgery:** a page on another site can make a browser send our cookie, but it can't add `X-Device-Token` or `Authorization` without a CORS preflight, and the Worker answers none. It can offer subprotocols on a live upgrade, but a browser always sends `Origin` there, so the first rule refuses it. That is also why there is no CORS handling, and why adding any would need this section thought through again.

## Accounts

`PUT /api/users/me/account` adds the device user to the signed-in account. With no device user there is nothing to do, so it is safe to repeat, and a call that was cut short finishes on the next one. The client makes it after sign-in and on every load while signed in.

- **The account has no user yet:** the device user becomes the account user and loses its device token.
- **The account already has a user:** the device user merges into it, in two steps.
  1. In each story where both are writers, the device user's participant leaves, as any leave does, and hands its last read passage on if it is further. This comes first because a user may have only one active participant in a story. A turn that one of the two has reserved is given up where the other writes or wrote last.
  2. One batch moves the rest to the account user and deletes the device user. The account user keeps its own default name if it has one, each story keeps the name its participant has there, a block that would be a repeat or would point at itself is dropped, and the account user's suggestion consent, given or not, is the one that stays. A new table with a user ID needs a line in `mergeUserInto` (`src/worker/db/userRepo.ts`), or the delete fails on its foreign key. If either user is suspended, both are first suspended and taken out of every story.
- **It gives up with 409 `stale_turn`** when other writes keep getting in first. The client tries once more.

## Deleting data

`DELETE /api/users/me` erases what we hold of whoever asks: the session token's user and, beside a session token, the device user too. It needs no body.

- **Every story is left first,** as a suspension takes someone out, and one batch then empties each user. The batch writes nothing while the user is still a writer somewhere or has a turn reserved. The user row stays, with no name or sign-in, so that the turn order and the passages' places still hold.
- **It answers 409 `stale_turn`** when stories are left to leave or one keeps moving. The same call again carries on, and the client repeats it.
- **It answers 404 `not_found`** when no session token came and the device token names nobody. A merge may have moved what the device held to an account, so the client doesn't say that it is deleted. A lost answer followed by a repeat looks the same.
- **A signed-in deletion also deletes the Clerk user,** after our data. It is named by the session, never by our row, so a repeat still reaches it. A failure there is 500 `internal_error`, and the call again tries it again. Without `CLERK_SECRET_KEY` the request is refused before anything changes.
- **A deleted account stays deleted while its token still verifies.** A one-way hash of the Clerk user ID is kept, and `PUT /api/users/me/account` and any route that would make a user for it answer 401 `invalid_session_token`.
- **A deleted user writes nothing.** The guarded writes test the mark in SQL, so a request that read the user before the deletion saves nothing.
- **The answer expires the browser's cookie.** A store app forgets its own device token.

## What a client must never do

- **Send a request as anonymous while someone is signed in.** The answer would be another user's: an empty list of blocks would show a blocked author's text, and a push subscription would be dropped. The client waits for Clerk for up to `SIGN_IN_STATE_WAIT_MS`, and then sends requests as anonymous only if nobody is known to be signed in.
- **Load the list of blocks after a sign-in before the merge has succeeded.** Until then the account lacks the blocks made on this device.
- **Show the join page because a session ended.** Joining would make the writer a second participant. A reload forgets that the session ended, so there the page does show, with its own link to sign in.
- **Sign out before turning notifications off, or send either push request before Clerk has loaded.** A `DELETE` sent as anonymous answers 204 and removes nothing, so a store app goes on getting the account's pushes. A `PUT` sent as anonymous drops the row, or moves it to the device user. The web app waits only `SIGN_IN_STATE_WAIT_MS` and then sends its `PUT` as anonymous ([#546](https://github.com/ebh/andthen/issues/546)).
- **Put a story's ID in the sign-in page's address.** Clerk sees that address, and anyone with the ID can join the story.
- **Cache a session token.** It lasts about a minute, so each request and each reconnect asks Clerk for one.

## Versioning

The client sends its API level as `X-Api-Level` on every request. A level below `MIN_API_LEVEL` is 426 `client_outdated`, and the app replaces the page with an update screen. A request with no header is accepted, so curl and uptime checks work.

- **Keep the level for a change that only adds:** an optional request or response field, a route or an error code. A client ignores a field it doesn't know, treats an unknown code as the failure `unknown_code` with a general message, and refetches on a live message of any shape.
- **Make an added field optional in the schema, even though the Worker always sends it.** The app may meet an older Worker, and the messages in the newest folder of `src/shared/fixtures/` must still parse. Say in the schema what its absence means.
- **Raise `API_LEVEL` for anything else.** If a message changed, add a `src/shared/fixtures/level<N>/` folder with the new ones and test it in `src/shared/compat.test.ts`. Leave the older folders alone, and for every level from `MIN_API_LEVEL` up keep testing that its requests are accepted and that the Worker's answers still carry what it reads. The compatibility step a breaking change needs is in `.claude/rules/api.md`. Raise `MIN_API_LEVEL` only when old clients must be locked out ("Raising `MIN_API_LEVEL`" in `docs/deployment.md`).
- **A live socket carries no level,** because a browser can't set a header on one, and an open socket is never rechecked. The refetch a client makes on every open carries the level instead.

## Your stories

- **The turn is worked out for the moment of the request,** as in the story view, so an expired turn shows its new holder.
- **The page is bounded and the work is not.** The order depends on whose turn it is now, so the Worker reads every story of the user and then cuts the page. A story can be skipped or repeated when a turn moves between two pages. See "Accepted risks" in `docs/deployment.md`.

## Reports

A report names one of the reasons in `reportReasonSchema` and either a passage or an AI suggestion. A body with both, or with neither, is 400. A missing acceptance of the terms never refuses it, and neither does a suspension. A new report is emailed to the owner once it is saved; a failed email changes nothing in the answer.

- **`{passageId, reason}` reports one passage.** A user has one report per passage: a repeat answers with the first and keeps its reason, also once it is closed, and sends no email.
- **`{suggestionText, reason}` reports a suggestion,** which isn't stored, so the request carries its text. It is trimmed, and 400 when empty or longer than a passage. The turn doesn't matter. Each request is a report of its own, `SUGGESTION_REPORT_LIMIT` at most for one user and story in any `SUGGESTION_REPORT_WINDOW_MS`, and then 429 `too_many_reports`.

## Moderation

The owner acts on reports through routes of their own, which `pnpm moderate` calls. Their schemas are in `src/shared/moderationApi.ts`, which the app never imports.

- **The guards in steps 1 to 4 above run first,** so every `POST` sends `{}` as JSON.
- **The only credential is `Authorization: Bearer <MODERATION_SECRET>`.** It names no user: the routes never look one up, and a user's route given it answers `invalid_session_token`. A missing or wrong one is 401 `{error: "unauthorized"}`. With no secret, or one under `MODERATION_SECRET_MIN_LENGTH` characters, every request is refused.
- **`GET /api/reports` takes `limit` and `cursor`,** as "Your stories" does.
- **Each action logs one line,** with the action, the ID and the outcome.

## Removed passages

The owner can remove a passage that breaks the rules. It keeps its place, its author and its stored text, and no reader is sent the text.

- **`text` is `""` with `removed: true`** on a passage, and `openingRemoved: true` beside an empty `opening` in a story summary and in the `left_story` and `not_participant` bodies. All three marks are absent otherwise.
- **The author gets it blank too.**
- **Deleting a user's data removes their passages for good,** and empties the stored text. Each also carries `authorDeleted: true`, and its `authorName` is a stand-in. A client goes by the mark, never by the name, and offers no block on such an author.
- **A push quotes nothing of it, and suggestions skip it.** A story with nothing left to continue answers `ai_unavailable`, at no cost to the quota.
- **`src/worker/db/storyRepo.ts` blanks the text in the query,** and only the owner's reports read it as stored (`tools/verify/removedPassageText.repo.test.ts`).
- **Removing and restoring change no turn.** The live socket sends the current version, which is enough for a page to refetch.

## Suspended users

The owner can suspend a user who breaks the terms of service. A suspended user can't write anywhere and is in no story. Their passages stay.

- **Starting a story, joining, rejoining, adding a passage and asking for suggestions answer 403 `user_suspended`,** before the check that the caller is a participant, so that someone taken out of a story hears why. A report is never refused for it.
- **`left_story` adds `suspended: true`,** and the page then offers no way back.
- **Suspending marks the user first,** so that the guarded writes, which test the mark in SQL, refuse a request that read the user before it. Then it takes them out of their stories as a leave does, and gives up the turns they have reserved, `SUSPENSION_LEAVES_PER_REQUEST` at most, and answers 409 `stale_turn` when some are left or a story keeps moving. The same call again carries on.
- **A merge of a suspended user with another suspends both,** takes both out of every story, and leaves the account user suspended.
- **Unsuspending clears the mark only.** It puts them back in no story.

## Blocking

The server hides nothing. It lists the caller's blocks, and the client matches each `blockedUserId` against the author's user ID on a passage, a story summary and the `left_story` and `not_participant` bodies. The list is not paged, because the client needs all of it.

- **The one exception is a push.** It quotes a passage on a lock screen, where nobody can choose to reveal it, so the quote is left out when the reader blocks the author.
- **A merge can give a blocked author a new user ID,** and nothing tells the readers who blocked them. So the client fetches its list again whenever a page is about to show an author it has not seen, and shows "…" for that author until the list arrives (`src/client/services/blockList.ts`).
- **Known limits:**
  - A block made on one device shows on another only when that one next fetches its list, such as on a reload.
  - When a merge moves a blocked author's passages to a user who is already on the page, the list stays stale until a reload ([#308](https://github.com/ebh/andthen/issues/308)).
  - A `POST` that races a merge can answer 500 instead of 404 ([#175](https://github.com/ebh/andthen/issues/175)).
  - Suggestions are made from blocked passages too ([#149](https://github.com/ebh/andthen/issues/149)).

## Display names

A display name belongs to one story and stands beside every passage its writer has there, old ones too. `GET /api/users/me` gives the default name, which a client fills in for the next story.

- **A start or a join sends the `displayName` it showed the person.** A user with no default name must send one, and it becomes their default. `useDisplayNameIn` says where else a returning user's name goes, and is this story only when left out.
- **A join with no `displayName` is never `name_taken`.** A store app from before names belonged to stories sends none and can't ask for another, so a default name that is taken gets a number after it, in that story only. If its write loses a race, it is tried once more, and a second loss is `stale_turn`.
- **A leaver holds their name in the story,** because their passages still show it. A deleted user's is free.
- **A name taken in some stories is not an error when it goes to all of them.** Those stories keep the old name, and `storiesWithNameTaken` lists them.

## Content filter

A create, a join and a passage pass their text to the content filter before anything is written, after its length is checked. A refused request writes nothing.

For a passage or an opening, `text_not_allowed` also carries `words`, the part the filter refused, as its writer typed it. It is left out when the filter, asked about that part alone, allows it, and when the folded text is too long to search within the CPU a request has.

## Legal document acceptances

- **Only the current version of a `per-user` legal document can be accepted.** Anything else is 400, so nobody accepts a text that no longer applies.
- **Rows are added and never changed,** and a repeat adds another. They are the record of what a user agreed to, and go only when the user's data is deleted.
- **The terms of service are accepted once per user,** with `POST /api/users/me/legal-document-acceptances`, or by `termsOfServiceVersion` in a start, a join or a passage's `join`. That one is recorded in the request's batch, so a refused request records nothing, and it needs a user already. Until the current version is accepted, starting a story, joining, rejoining and adding a passage are refused. Nothing else is, so anyone can always read, skip and leave.
- **The copyright terms are accepted once per story,** by `copyrightTermsVersion` in the request that starts or joins it. A version that is not the current one is refused with the same code. The row is written in the batch that writes the participant, so a new participant is never written without it. Older participants have none.

## Sending again

A start and a passage can be sent again when the answer never came. The page gives the send a `requestId`, and a repeat with it answers as the first did: the same status and IDs, whatever the turn is by then.

- **A client waits for `PUT /api/users/me` before its first such send,** as the ID is looked up for the caller. Neither route creates a user.
- **An ID names one send.** One already given to another story, or to a start when sent with a passage, is `bad_request`.
- **A passage's `join` joins only if the passage is added.** It is for the reserver, and for a newcomer to a waiting story whose first letter never arrived, who must be able to reserve the turn. Anyone else is `not_your_turn`. Someone already writing in the story takes the ordinary path, and their `join` is read only for the terms of service.
- **Those two send `lastPassageId`,** the newest passage their page knew of, and no turn version is asked of them. Without it an old page could write after a passage its writer never saw, once they had lost the turn and reserved it again elsewhere.
- **Someone who comes back keeps their name.** A new writer with a name somebody there has is `name_taken`, even when they sent none.
- **A write that loses a race is read again** and weighed afresh, `SEND_ATTEMPTS` times in all, when the request has a `requestId` or a `join`.

## Joining, leaving and rejoining

- **A rejoin needs `copyrightTermsVersion` only from a user with no legal document acceptance of the current copyright terms for that story.** The `left_story` body lists what is still needed. A writer who stays in a story is never asked.
- **A leaver keeps their row,** so the join route answers `already_joined` and the way back is `rejoin`. Their last read passage is cleared. Every other route that needs a participant answers 403 `left_story`.
- **A story with nobody left in it stays open.** Anyone with the link can join and take the turn.
- **A story holds `MAX_PARTICIPANTS` writers,** because each can hold the turn for a whole turn window. One who left frees their place.
- **When several refusals fit a join,** the order is `already_joined`, `name_taken`, `story_full`.

- **While a turn is reserved, its place counts towards that limit** for everyone but the person it is for.

## Reserved turns

`PUT /api/stories/:storyId/writing` says that the caller's text box gained its first letter or lost its last. In a waiting story the first letter reserves the turn. 204 means that the caller may write: the turn is theirs, or they reserved it and may still finish first.

- **Nobody has to agree to anything to reserve a turn,** because nothing they wrote has been sent.
- **The route never creates a user.** If it did, a browser that lost the answer would lose its cookie too, come back as somebody else and find the turn taken. So a client waits for `PUT /api/users/me` first.
- **The caller names no turn version.** A write that gets in first makes the route read the story again, and 409 `stale_turn` comes only after `WRITING_ATTEMPTS`.
- **No answer says who reserved a turn.** `reservedTurn` in the story view says only whether it is the caller, and a client without it reads a story that waits.
- **A reserver who joins without a passage gives the turn up,** and takes a place at the end as anyone does.

## Suggestions

- **The limit is `SUGGESTION_LIMIT` per participant, so per story,** in any rolling hour. A person with a new cookie who joins again gets a fresh limit, and old `suggestion_requests` rows are not cleaned up.
- **A request takes its place before the model is called** and gives it back only when the call threw. Output that can't be used and a timeout may have been billed, so they keep it.
- **Each suggestion passes the content filter,** so one to three are sent. When it refuses them all, the answer is `ai_unavailable` and the place stays taken.
- **Story text goes to the model only after suggestion consent,** else the answer is 403 `suggestion_consent_missing`. It is checked after the turn and before the quota and the model. Only a yes is stored, with `PUT /api/users/me/suggestion-consent`, and `DELETE` on the same path clears it. It covers every story.
- **The story is untrusted input.** It goes to the model inside tags it can't forge (`src/worker/suggestions/prompt.ts`).

## Live updates

The story's `StoryRoom` sends `{"version": <turnVersion>}` to every open socket after each passage, skip, join, rejoin, leave and change to a reserved turn, when the turn holder starts or stops writing, and after time changes the turn. A client refetches the story on every open and on every JSON message, whatever its shape. It also refetches when its own clock says the turn has ended, in case the message is lost, and when the reader comes back to it, without waiting for the socket. In a browser it also refetches when the network returns.

- **Anyone with the story's link may listen,** as the story must only exist. The message carries nothing but the version. For sockets of people who are not in the story, the room holds `NON_PARTICIPANT_SOCKETS_PER_STORY` in all and `NON_PARTICIPANT_SOCKETS_PER_ADDRESS` from one address (an IPv6 address counts by its first four groups), and answers 429 past either. Writers' sockets are not counted.
- **A write never waits for the room.** The route tells the room after the D1 write, under `waitUntil`, and a failure is only logged.
- **The session token rides in the subprotocols,** because a browser can't set a header on a WebSocket (`src/shared/liveSubprotocol.ts`). A store app offers its session token the same way, and also sends `X-Device-Token` as a header. React Native adds an `Origin` to the upgrade, the Worker's own, so it passes the guard.
- **Identity is read at the upgrade only.** A writer who leaves, or whose session ends, keeps receiving version numbers until the socket closes. Nothing else is sent, and their next refetch is refused.
- **The room's alarm makes the changes that time brings.** A notification only brings it earlier, because notifications can arrive in another order than their writes, and two can carry one version. One with no such moment leaves it, because an alarm that finds nothing to do changes nothing. It reads the story again and decides from the clock, so firing twice, early or late does no harm (`src/worker/stories/turnTimeout.ts`).

## Push

A write or a timeout that hands someone the turn sends "Your turn" to that user's browsers and store apps. A passage or a join also tells the other writers, on the devices that asked for all story events. A rejoin with no passage tells them nothing, or leaving and rejoining could spam them. Each event sends a device at most one notification, and all of a story's replace each other. `src/worker/push/storyEventNotifications.ts` decides who is told, and `turnNotification.ts` what it says.

- **The turn holder is never told of a join,** because it would replace their "Your turn". Whoever made the request is told nothing (a merge can push the person whose devices are being joined).
- **A request sends what its writes queued once it has answered,** even when it failed part way. It posts to `MAX_BROWSER_PUSHES_PER_REQUEST` browsers at most, those of the soonest writers first. The holders' browsers and the store apps go before the other browsers.

- **A subscription belongs to a user, not a story,** and to whoever sent it last: holding the endpoint or token proves the request comes from that device.
- **A user keeps the `PUSH_DEVICES_PER_USER` browsers saved last, and as many store apps.** A `PUT` of one more drops the one saved longest ago. Each `PUT` counts as a save, so a device in use outlasts one that isn't.
- **`allStoryEvents` in a `PUT` asks for new passages and new writers too.** A new device that leaves it out is told only of its user's turn, and a stored one keeps what it had, unless another user takes it over.
- **A `PUT` from a request that names no user deletes the row.** A session that ended on another device then stops pushing to this one on its next load. This is why a client must know who is signed in before it sends one.
- **The Worker posts only to known push services.** A browser's endpoint must be on a host listed in `src/shared/api.ts`; a new push service is added there.
- **Store apps go through Expo's push service, not straight to Apple.** Expo holds the APNs key, so the Worker needs no new secret.
- **"Delivered" means the push service took the message,** not that the phone showed it. Expo's receipts are not read.
- **A browser that fails to tell the Worker it is off is off anyway, and a store app is not.** The browser has unsubscribed, and the Worker drops its row at the next push. An app would go on receiving pushes, so its switch stays on until the `DELETE` works.

## Writes and races

- **A write that touches the turn is atomic and takes effect only while the story is still at the `turn_version` the route loaded.** One that lost a race changes nothing and answers 409 `stale_turn`, or `story_full` or `name_taken` when that is why. A join with no `displayName` is the exception (see "Display names"), as is a passage with a `requestId` or a `join` (see "Sending again").
- **Insert the new row before updating the story,** so both statements test the same unchanged version.
- **Any change to participants or passages that the turn depends on must bump the version.** Membership and free places are checked against the loaded story. A rename doesn't bump it, because no turn depends on a name. So each write that gives a name tests in its own SQL that nobody else in the story has it.
- **Three writes sit outside this guard.** Saving the last read passage only moves it forward, and the turn doesn't depend on it. Saving that the turn holder is writing, or that the reserver's box is empty once somebody holds the turn, tests the version and doesn't raise it, because the holder's own passage names the version they saw. A merge (`mergeUserInto`) tests the device user's name instead, and raises the version where it changes who wrote last or who reserved the turn, so a write that loaded the story before it is refused. A write by the device user that a merge has just deleted saves nothing and answers 500 ([#175](https://github.com/ebh/andthen/issues/175)).
- **To learn why a batch failed, ask the database again.** The wording of a constraint error differs between Miniflare and D1.
