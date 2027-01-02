# Domain terms

The words this app uses, each with one meaning. `.claude/rules/naming.md` says how to add a word. A name in the code appears here only when it differs from the word.

## Story and its text

- **Story:** one text that a group writes together, in turns.
- **Passage:** a section of a story's text. It can be part of a sentence, a sentence or a whole paragraph.
- **Opening:** the first passage of a story, written by its creator when they start it.
- **Paragraph start:** whether a passage opens a new paragraph or continues the last one. The opening always starts one.
- **Last read passage:** the furthest passage a participant has reached in a story. It only moves forward, until the participant leaves, which clears it. It follows the participant across their devices and is never shown to anyone else.
- **Draft:** the text a turn holder has typed but not added to the story, or an opening whose story has not been started. It stays on their device until it is in a story.
- **Contribution:** what a user adds to a story. Today every contribution is a passage. Edits, comments and votes will be contributions too (see "Reserved").
- **Removed passage:** a passage nobody can read now, because we removed it or its author deleted their data. Its place in the story stays, and a short note stands in for the text. Not the same as an obscured passage, which only the reader who blocked its author sees that way.
- **Author:** the user who wrote a passage. For who shares in a story's copyright, see Passage author.
- **Contributor:** a user who has made at least one contribution of any kind. The last contributor is the participant whose user made the most recent contribution; the turn passes over them.
- **Suggestion:** an AI-written passage offered to the turn holder. It only fills the text box; the participant decides what to send.
- **Suggestion consent:** a user's yes to sending story text to the AI, which they can withdraw. Only a yes is kept.
- **Content filter:** the check on text before it is saved or shown. It covers passages, openings, display names and suggestions.
- **Report:** a participant telling us that a passage or a suggestion breaks the rules. The author is not told.

## People

- **User:** one person across stories. Passages, participants, push subscriptions and the default name belong to a user. A user is anonymous until it has an account, and is then an account user.
- **Participant:** someone who has joined a story. The same person in two stories is two participants. After a merge, a user can also hold a participant who has left a story the user is still in.
- **Writer:** a participant who may write passages. Today every participant is a writer, so the role is not stored. A writer's user is the author of the passages they write.
- **Display name:** the name shown beside a participant's passages in one story. No two users in a story share one, ignoring case, and one who left still holds theirs. The same person can have different names in different stories.
- **Default name:** the display name filled in for a user the next time they start or join a story. The first name a user gives becomes it. Two users can have the same one. In code it is the user's `displayName`.
- **Invite link:** a story's URL, shared so others can join. Anyone with it sees the opening and the writers' names, and can join. It is the same https link on the web and in the store apps.
- **Device token:** the random secret that says which user a device is while nobody is signed in on it. A browser carries it in the browser token cookie, and a store app sends it in a header. A user can have several devices, each with its own. Signing in on a device makes its token name nobody.
- **Browser token:** the cookie that carries the device token on the web. The code still says "browser token" in places where it means the device token (`hashBrowserToken`, `users.browser_token_hash`).
- **Device user:** the user that this device's device token names. They are anonymous, unless they signed in to an account on another of their devices.
- **Account:** a sign-in that a user can hold, so the same person reaches their stories from any device. It is optional: the app works without one.
  - **Signing in:** the first time an account signs in on a device, the account is attached to that device's user, who keeps their stories. When the account already belongs to another user, the two merge (see "Merge").
  - **Signing out:** the device is anonymous again. Its stories are not on it any more, because they belong to the account.
  - **Sign-in provider:** a service the person chooses to sign in with instead of an emailed code, such as Google or Apple. We keep only the Clerk user ID, as for any account.
- **Browser-to-app handover:** making the app the user that a browser is, without an account. The browser makes a secret that works once and for a few minutes, and the app shows it to the server. An app with no stories becomes that user. An app with stories or an account of its own merges them in, after the person agrees.
  - **App-started:** the app opened the browser and keeps a secret of its own. Only this way proves that the two belong to one person.
  - **Page-started:** the person pressed a button on a page in the browser.
  - **Typed:** the person typed a browser-to-app code.
  - **Pass:** the secret of a handover that goes in a link.
- **Browser-to-app code:** the secret of a typed handover: six letters and digits that a person reads in the browser and types in the app.
- **Linked device:** a device that a handover made a user's. An app-started link is proven. A page-started or a typed one is not, because a stranger could have sent the link or the code, so it stops working before its user gains an account or more stories.
- **Merge:** folding one user into another, always an anonymous one: the device user into the account user after a sign-in, or the browser's user and the app's user after a handover. What the first holds moves to the second, and the first is deleted. The user who stays keeps their default name and takes the other's only when they have none. Each story keeps showing the name it showed. When both are writers in one story, the participant of the user who goes leaves it first; joining the two participants into one is [#48](https://github.com/ebh/andthen/issues/48).
- **Block:** one user chooses to hide another user's passages, in every story. They are hidden only from the user who blocks. It points from user to user, never at a participant. The blocked user is not told, and can still write and hold turns.
- **Obscured:** how a passage or an opening shows when its author is blocked: a short label stands in for the text. Pressing a passage shows its text without unblocking the author. While the list of blocks can't be loaded, everyone else's text is obscured too. `src/client/platform/platformHiddenLabels.ts` and `src/client/logic/blockMessages.ts` have the labels.
- **Suspended user:** a user we have stopped from writing. They are out of every story, and can't start, join, rejoin, write or ask for suggestions until the suspension is lifted. They can still delete their data.
- **Deleted user:** what remains of a user after deletion, with no name or text. It keeps the places of their passages and turns in shared stories.
- **`me`:** the reserved user ID in a path that means the user making the request.
- **Session token:** the short-lived proof that a request comes from a signed-in account.
- **My stories:** the stories a user is in and has not left, on every device that user is signed in on.
- **Page:** the next batch of a user's stories.
- **Cursor:** where a page ended. Clients treat it as opaque.
- **Leave and rejoin:** a participant who leaves stays the same participant if they rejoin. Rejoining puts them last in the turn order.

## Turns

- **Turn order:** the participants who are still in a story, in the order they take turns. After the last participant the turn goes back to the first.
- **Turn:** the right to add the next passage. One participant holds it at a time.
- **Turn holder:** the participant whose turn it is.
- **Waiting:** a story with no turn holder and no timer. It happens when its only participant wrote last, or when nobody is left in it. It waits until someone joins.
- **Turn window:** how long a holder has before the turn moves on.
- **Turn version:** a counter that goes up by one for each contribution, skip, expired window, join, rejoin and leave, so a request made against an old turn can be refused.
- **Skip:** any participant but the holder passes the turn to the next one.

## Live and background

- **Live update:** a message from the story's WebSocket telling clients to refetch.
- **StoryRoom:** the Durable Object that fans out live updates and runs the turn window alarm. It holds no story data; D1 does.
- **Push subscription:** a browser's Web Push endpoint, used to say "it's your turn". It belongs to a user, not a story.
- **Store app push token:** the Expo push token of an installed store app (never the web), used to say "it's your turn". It belongs to a user, not a story. A browser's equivalent is a push subscription.
- **VAPID public key:** the public half of the key pair the Worker signs browser pushes with (VAPID, Voluntary Application Server Identification). It is the same for every user and is not a subscription.
- **Install:** putting the app on a device so it opens in its own window. The web app is installed from the browser, and a store app from its store.
- **API level:** the whole number a client sends to say which version of the API it speaks. It is raised only for a change that breaks shipped clients.

## Legal documents

- **Legal document:** a text people agree to or are told about.
  - **Version:** one numbered text of a legal document. A merged version is never edited; a change is a new version.
- **Legal page:** the web page of one version of a legal document.
- **Help doc:** a public page that tells a person how to do something in the app.
- **Terms of service:** the rules for using andthen.page, including the licence that lets the app store, show and send the text of stories on. It applies to every story, whatever copyright model it uses.
- **Privacy policy:** what personal information the app stores and sends, where, and for how long.
- **Copyright terms:** the deal between the writers of a story about who may use the story's text.
- **Copyright model:** one set of copyright terms a story can follow. Today there is one, `equal-shares`: every passage author may use the whole story, and money from commercial use is split equally. A change to what a model means is a new model, not a new version.
- **Legal document acceptance:** one user's recorded yes to one version of one legal document and, for one accepted per story, the story. Every name built on this term uses the full phrase, never "acceptance" or "accepted" alone, because the privacy policy is a legal document that is shown and never accepted.
  - **Legal document acceptance required:** how often a legal document needs one: `per-user` is once per user (terms of service), `per-story` is once per story (copyright terms) and `none` is never (privacy policy).
  - **Missing legal document acceptances:** the current version of every `per-user` legal document that a user has not accepted, and, for one story, the copyright terms they have not accepted for it. A new version is missing for everyone again.
- **Passage author:** a person who wrote at least one passage in a story, including one who has left. Only passage authors hold authorship of the story for copyright; once edits, comments and votes exist, taking part in those ways will not make someone a passage author.

## Reserved

Words kept for planned features. None exists in the code yet. Each links to the issue that holds the idea. If a reserved word fits something new, ask the owner whether to keep reserving it before using it.

- **Role:** what a participant may do in a story: reader, writer, editor, admin, voter or commenter. All but possibly admin are participants. [#49](https://github.com/ebh/andthen/issues/49)
- **Organisation:** a group of users, such as a company running a team exercise. [#50](https://github.com/ebh/andthen/issues/50)
- **Edit:** a contribution that changes a passage. [#52](https://github.com/ebh/andthen/issues/52)
- **Comment:** a contribution that discusses a passage. [#53](https://github.com/ebh/andthen/issues/53)
- **Vote:** a contribution that states a preference about a passage. [#54](https://github.com/ebh/andthen/issues/54)
